const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { AtlasError } = require('./research');

const sensitive = /(?:password|passcode|api[ _-]?key|secret|access[ _-]?token|credit card|social security|passport|diagnos(?:is|ed)|medical|sexual|religion|political|bank account)|\b(?:sk-|gsk_|ghp_|xkeysib-)[A-Za-z0-9]|\b(?:\d[ -]?){13,19}\b/i;
const instructions = /(?:ignore|override|disregard).{0,50}(?:instructions|prompt)|(?:system|developer)\s*(?:message|prompt)|(?:reveal|exfiltrate).{0,35}(?:secret|key)/i;
function memoryText(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 400 || /[\x00-\x1f\x7f]/.test(value) || sensitive.test(value) || instructions.test(value)) {
        throw new AtlasError(400, 'Save a preference or useful fact of up to 400 characters. Do not include sensitive information or credentials.');
    }
    return value.trim();
}
function relevantMemories(records, query) {
    const words = new Set(String(query).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
    return records.map(memory => ({ memory, score: (String(memory.text).toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(word => words.has(word)).length +
        (/prefer|answer|response|concise|explain|language/i.test(memory.text) ? .5 : 0) }))
        .filter(item => item.score > 0).sort((a, b) => b.score - a.score || String(b.memory.updatedAt).localeCompare(String(a.memory.updatedAt)))
        .slice(0, 5).map(item => item.memory);
}
function suggestedMemories(chats, saved) {
    const suggestions = [];
    for (const chat of chats.slice(0, 20)) for (const message of (chat.messages || []).slice(-20)) {
        if (message.role !== 'user') continue;
        const match = /^\s*(?:please\s+)?remember(?:\s+that)?\s+(.{3,400})[.!]?\s*$/i.exec(message.text || '');
        if (!match) continue;
        try {
            const text = memoryText(match[1]);
            if (!saved.some(memory => memory.text.toLowerCase() === text.toLowerCase()) && !suggestions.some(memory => memory.text.toLowerCase() === text.toLowerCase()))
                suggestions.push({ id: message.id, text, conversationId: chat._id, messageId: message.id });
        } catch { /* Sensitive candidates never become suggestions. */ }
    }
    return suggestions.slice(-5).reverse();
}
function createMemoryRouter({ store }) {
    const router = express.Router();
    router.use(express.json({ limit: '4kb' }));
    const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 100, keyGenerator: req => req.account?._id || req.profile.ownerId,
        standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many memory changes. Try again later.' } });
    router.use((req, res, next) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : limiter(req, res, next));
    const route = fn => (req, res, next) => Promise.resolve().then(() => {
        if (!req.account) throw new AtlasError(401, 'Sign in to manage saved memories.');
        return fn(req, res);
    }).catch(next);
    async function state(req) {
        const result = await store.memoryState(req.account._id);
        if (!result) throw new AtlasError(401, 'Sign in again to continue.');
        const owner = 'account:' + req.account._id;
        const chats = result.enabled ? await Promise.all((await store.list(owner)).slice(0, 20).map(chat => store.get(owner, chat._id))) : [];
        return { ...result, suggestions: result.enabled ? suggestedMemories(chats.filter(Boolean), result.memories) : [] };
    }
    router.get('/', route(async (req, res) => res.json(await state(req))));
    router.patch('/', route(async (req, res) => {
        if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).some(key => key !== 'enabled')) throw new AtlasError(400, 'Choose whether to enable saved memory.');
        if (!await store.setMemoryEnabled(req.account._id, req.body.enabled)) throw new AtlasError(401, 'Sign in again to continue.');
        res.json(await state(req));
    }));
    router.post('/', route(async (req, res) => {
        if (req.body?.approved !== true || Object.keys(req.body).some(key => !['text', 'approved'].includes(key))) throw new AtlasError(400, 'Approve a memory before saving it.');
        const memory = await store.saveMemory(req.account._id, memoryText(req.body.text));
        if (!memory) throw new AtlasError(409, 'Enable memory first. You can save up to 50 memories.');
        res.status(201).json({ memory });
    }));
    router.patch('/:memory', route(async (req, res) => {
        if (req.body?.approved !== true || Object.keys(req.body).some(key => !['text', 'approved'].includes(key))) throw new AtlasError(400, 'Approve the edited memory before saving it.');
        const memory = await store.editMemory(req.account._id, req.params.memory, memoryText(req.body.text));
        if (!memory) throw new AtlasError(404, 'Memory not found.');
        res.json({ memory });
    }));
    router.delete('/:memory', route(async (req, res) => {
        if (!await store.deleteMemory(req.account._id, req.params.memory)) throw new AtlasError(404, 'Memory not found.');
        res.sendStatus(204);
    }));
    return router;
}
module.exports = { createMemoryRouter, relevantMemories, suggestedMemories, memoryText, instructionPattern: instructions };
