'use strict';
const { conversationContext } = require('./model-router');
const follow = /\b(?:those|these|them|that|above|same|more|another|instead|only|second|first|what about|which one)\b/i;
const documentRequest = /\b(?:pdf|document|page\s+(?:\d+|one|two|three)|chapter|uploaded file)\b/i;
const words = text => new Set(String(text || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);
const filterKeys = new Set(['role', 'location', 'work style', 'experience', 'employment type', 'product', 'delivery country', 'budget', 'currency', 'requirements']);
function resolveConversation(original, messages = [], { hasFile = false } = {}) {
    const { intent } = require('./research');
    const input = { ...original, filters: { ...original.filters } };
    const reports = messages.filter(message => message.role === 'assistant' && message.report?.sources?.length);
    let chosen = reports.at(-1);
    const queryWords = words(input.text);
    if (!hasFile && documentRequest.test(input.text)) {
        const documents = reports.filter(message => message.report.sources.some(source => !source.url));
        chosen = documents.map((message, index) => ({ message, score: index / Math.max(1, documents.length) +
            message.report.sources.filter(source => !source.url).reduce((score, source) => score + [...words(source.title)].filter(word => queryWords.has(word)).length * 3, 0) }))
            .sort((a, b) => b.score - a.score)[0]?.message;
        const ordinal = /\b(first|second|third)\s+(?:pdf|document|file)\b/i.exec(input.text);
        if (ordinal) {
            const seen = new Set();
            const distinct = documents.filter(message => { const source = message.report.sources.find(item => !item.url); const id = source.documentId || source.title; if (seen.has(id)) return false; seen.add(id); return true; });
            chosen = distinct[['first', 'second', 'third'].indexOf(ordinal[1].toLowerCase())];
        }
    } else if (follow.test(input.text)) {
        const ranked = reports.map((message, index) => ({ message, score: index / Math.max(1, reports.length) +
            [...words(JSON.stringify(message.report.listings || []) + ' ' + message.report.sources.map(source => source.title).join(' '))].filter(word => queryWords.has(word)).length }));
        chosen = ranked.sort((a, b) => b.score - a.score)[0]?.message;
    }
    const prior = chosen?.report;
    let kind = intent(input.text, input.mode, hasFile, prior);
    if (!hasFile && documentRequest.test(input.text) && prior?.sources.some(source => !source.url) && (!input.mode || input.mode === 'auto')) kind = 'pdf';
    const previousRequest = chosen && (messages.find(message => message.id === chosen.replyTo && message.role === 'user') ||
        messages.slice(0, messages.indexOf(chosen)).findLast(message => message.role === 'user'));
    if (previousRequest && follow.test(input.text) && (kind === prior.kind || kind === 'pdf')) {
        const inherited = Object.fromEntries(Object.entries(previousRequest.filters || {}).filter(([key]) => filterKeys.has(key)));
        input.filters = { ...inherited, ...input.filters };
        if (/\bremote\b/i.test(input.text)) input.filters['work style'] = 'Remote';
        if (/\b(?:hybrid|on.site)\b/i.test(input.text)) input.filters['work style'] = /hybrid/i.test(input.text) ? 'Hybrid' : 'On-site';
        const location = /\b(?:in|near|around|based in)\s+([A-Z][\p{L}-]*(?:\s+[A-Z][\p{L}-]*){0,2})/u.exec(input.text);
        if (location) input.filters[kind === 'marketplace' ? 'delivery country' : 'location'] = location[1];
        const experience = /\b(junior|senior|entry.level|mid.level)\b/i.exec(input.text);
        if (kind === 'jobs' && experience) input.filters.experience = experience[1];
        const budget = /\b(?:under|below|budget(?: of)?)\s*([$€£]?\s*\d+(?:\.\d+)?(?:\s*(?:USD|EUR|TND|GBP|CAD|AUD))?)\b/i.exec(input.text);
        if (kind === 'marketplace' && budget) input.filters.budget = budget[1];
        let objective = previousRequest.task?.objective || previousRequest.text;
        for (const [field, previousValue] of Object.entries(inherited)) {
            if (input.filters[field] !== previousValue) objective = String(objective).replace(new RegExp(String(previousValue).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
        }
        input.resolvedText = `${String(objective).slice(0, 1000)}\nFollow-up requirements (new requirements take precedence): ${input.text.slice(0, 1300)}`;
    } else input.resolvedText = input.text;
    const recent = conversationContext(messages, input.depth);
    const relevant = messages.filter(message => !messages.slice(-8).includes(message) && [...words(message.text)].filter(word => queryWords.has(word)).length >= 2)
        .slice(-2).map(message => ({ role: message.role, content: String(message.text || '').slice(0, 1200) }));
    const task = { objective: input.resolvedText, filters: input.filters, document: prior?.sources.find(source => !source.url)?.documentId };
    input.task = task;
    return { input, kind, prior, context: [...relevant, ...recent], task };
}
function validatedTimezone(value) { try { if (typeof value === 'string' && value.length <= 80) { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return value; } } catch {} return 'UTC'; }
module.exports = { resolveConversation, validatedTimezone, documentRequest };
