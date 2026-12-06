const express = require('express');
const multer = require('multer');
const { createHmac, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { createStore } = require('./store');
const { createAccounts } = require('./accounts');
const { createAdministration } = require('./administration');
const { enforceControls, explicitContent } = require('./account-controls');
const { profileFor, conversationContext } = require('./model-router');
const { createMemoryRouter, relevantMemories } = require('./memory');
const { createTemporaryStore } = require('./temporary-store');
const { createProjectRouter } = require('./projects');
const { createLibraryRouter, checkUpload, DOCUMENT_ID } = require('./documents');
const { documentRequest } = require('./intelligence-context');
const { AtlasError, LIMITS, clean, intent, canReuseEvidence, providerClients, research } = require('./research');

const MODE = new Set(['auto', 'chat', 'jobs', 'marketplace', 'research', 'pdf']);
const FILTERS = ['role', 'location', 'work style', 'experience', 'employment type', 'product',
    'delivery country', 'budget', 'currency', 'requirements'];
const ID = /^[0-9a-f-]{36}$/;
const MAX_MESSAGES = 100;

function standaloneProfile(env) {
    const secret = env.SESSION_SECRET || randomBytes(32).toString('hex');
    const signature = id => createHmac('sha256', secret).update(id).digest('hex');
    return (req, res, next) => {
        const cookie = req.headers.cookie?.match(/(?:^|;\s*)atlas_session=([a-f0-9-]{36})\.([a-f0-9]{64})(?:;|$)/);
        let id = cookie?.[1];
        if (!id || !timingSafeEqual(Buffer.from(cookie[2]), Buffer.from(signature(id)))) {
            id = randomUUID();
            res.cookie('atlas_session', id + '.' + signature(id), {
                httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/atlas', maxAge: 30 * 86400_000
            });
        }
        req.profile = { ownerId: 'guest:' + id, mode: 'guest' };
        next();
    };
}

function normalizeInput(body, file) {
    const mode = MODE.has(body.mode) ? body.mode : 'auto';
    const depth = body.depth === 'detailed' ? 'detailed' : 'quick';
    let data = body.filters || {};
    if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { throw new AtlasError(400, 'Invalid search filters.'); }
    }
    const filters = Object.fromEntries(FILTERS.map(key => [key, clean(data?.[key], 160)]).filter(([, value]) => value));
    const raw = typeof body.text === 'string' ? body.text.trim() : '';
    if (raw.length > 2500) throw new AtlasError(400, 'Keep your message under 2,500 characters.');
    let documentIds = body.documentIds || [];
    if (typeof documentIds === 'string') {
        try { documentIds = JSON.parse(documentIds); } catch { throw new AtlasError(400, 'Invalid document selection.'); }
    }
    if (!Array.isArray(documentIds) || documentIds.length > 3 || documentIds.some(id => typeof id !== 'string' || !DOCUMENT_ID.test(id))) {
        throw new AtlasError(400, 'Choose up to three documents from your library.');
    }
    documentIds = [...new Set(documentIds)];
    const text = raw || filters.role || filters.product || (file || documentIds.length ? 'Summarize this document.' : '');
    const refresh = typeof body.refresh === 'string' && ID.test(body.refresh) ? body.refresh : '';
    if (!text && !refresh) throw new AtlasError(400, 'Enter a message or attach a document.');
    if (!ID.test(body.clientId || '')) throw new AtlasError(400, 'Invalid message ID.');
    let timezone = 'UTC';
    if (typeof body.timezone === 'string' && body.timezone.length <= 100) {
        try { timezone = new Intl.DateTimeFormat('en', { timeZone: body.timezone }).resolvedOptions().timeZone; } catch { throw new AtlasError(400, 'Choose a valid timezone.'); }
    }
    return { text, mode, depth, filters, clientId: body.clientId, refresh, timezone, documentIds };
}

function createAtlasRouter({ profileMiddleware, env = process.env, store = createStore(env), clients = providerClients({ env, store }), authProviders, emailDelivery, verificationClock } = {}) {
    const router = express.Router();
    const accounts = createAccounts({ store, env, providers: authProviders, emailDelivery, verificationClock });
    const runs = new Map();
    const active = new Map();
    const maxActive = Math.max(1, Number.parseInt(env.ATLAS_MAX_ACTIVE, 10) || 2);
    const temporary = createTemporaryStore({ onExpire: chat => {
        for (const [id, run] of runs) if (run.conversation === chat._id && run.owner === chat.owner) {
            if (!run.finished) run.controller.abort(new AtlasError(499, 'Temporary chat closed.'));
            runs.delete(id);
        }
        try { require('./document-index').releaseDocumentContext(chat.owner, chat._id); } catch { /* Optional v2 cache. */ }
    } });
    const chatStore = chat => chat.temporary ? temporary : store;
    const intelligenceV2 = env.ATLAS_INTELLIGENCE_V2 === 'true';
    let draining = false;
    const accountWrites = new Map();
    const accountMaintenance = new Set();
    const creatingChats = new Set();
    const upload = multer({ storage: multer.memoryStorage(), limits: {
        fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 12_000, parts: 11
    } });
    const route = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res))
        .catch(next).finally(() => req.atlasMutationDone?.());
    const owner = req => req.profile.ownerId;
    const keyFor = (ownerId, id) => ownerId + '/' + id;

    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
            const origin = req.get('origin');
            try {
                const embeddedSameOrigin = origin === 'null' && req.get('sec-fetch-site') === 'same-origin';
                if (req.get('sec-fetch-site') === 'cross-site' ||
                    (origin && !embeddedSameOrigin && new URL(origin).host !== req.get('host'))) throw new Error();
            } catch {
                return res.status(403).json({ error: 'Use Atlas from its own website.' });
            }
        }
        next();
    });
    router.use(profileMiddleware || standaloneProfile(env));
    router.use((req, res, next) => accounts.attach(req).then(() => next(), next));
    router.use((req, res, next) => {
        if (req.get('authorization') && req.profile.mode !== 'account') {
            return res.status(401).json({ error: 'Sign in again to continue.' });
        }
        next();
    });
    router.get('/profile', (req, res) => res.json({ mode: req.profile.mode, user: accounts.user(req) }));
    router.get('/capabilities', (req, res) => res.json({ models: clients.describe?.() || { configured: false },
        modes: Object.fromEntries(['quick', 'detailed'].map(depth => [depth, { ...LIMITS[depth], chatMs: profileFor(depth).chatMs }])) }));
    router.use((req, res, next) => {
        try { store.ready(); next(); } catch (error) { next(error); }
    });
    router.use((req, res, next) => {
        if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
        const identity = owner(req);
        const requestPath = req.path.toLowerCase().replace(/\/+$/, '');
        const destructive = (req.method === 'DELETE' && requestPath === '/account') ||
            (req.method === 'POST' && requestPath === '/account/delete-chats');
        if (accountMaintenance.has(identity) || (destructive && ((accountWrites.get(identity) || 0) > 0 ||
            [...active.values()].some(id => runs.get(id)?.owner === identity)))) {
            return next(new AtlasError(409, 'Finish or stop the current account activity before deleting data.'));
        }
        if (destructive) accountMaintenance.add(identity);
        else accountWrites.set(identity, (accountWrites.get(identity) || 0) + 1);
        let released = false;
        const timeout = setTimeout(() => {
            if (req.aborted || res.destroyed) release();
        }, 180_000);
        timeout.unref();
        function release() {
            if (released) return;
            released = true;
            clearTimeout(timeout);
            if (destructive) accountMaintenance.delete(identity);
            else {
                const remaining = (accountWrites.get(identity) || 1) - 1;
                if (remaining) accountWrites.set(identity, remaining); else accountWrites.delete(identity);
            }
        }
        req.atlasMutationDone = release;
        res.once('finish', release);
        if (req.account) accounts.current(req).then(user => {
            if (!user || user._id !== req.account._id) throw new AtlasError(401, 'Sign in again to continue.');
            req.account = user;
            next();
        }).catch(next);
        else next();
    });
    router.use((req, res, next) => {
        const path = req.path.toLowerCase().replace(/\/+$/, '');
        if ((req.method === 'POST' && ['/auth/logout', '/account/delete-chats'].includes(path)) || (req.method === 'DELETE' && path === '/account')) {
            const ownerId = owner(req);
            res.once('finish', () => { if (res.statusCode >= 200 && res.statusCode < 300) {
                temporary.clearOwner(ownerId);
                try { require('./document-index').releaseDocumentContext(ownerId); } catch { /* Optional v2 cache. */ }
            } });
        }
        next();
    });
    router.use('/auth', accounts.router);
    router.use('/account/memories', createMemoryRouter({ store }));
    router.use('/projects', createProjectRouter({ store }));
    router.use('/documents', createLibraryRouter({ store, AtlasError,
        enforceUpload: req => enforceControls({ user: req.account, input: { text: '', filters: {} }, kind: 'pdf', hasFile: true }) }));
    router.use('/account', accounts.settingsRouter);
    router.use('/admin', createAdministration({ store, accounts, env }));

    async function conversation(req) {
        if (!ID.test(req.params.id)) throw new AtlasError(404, 'Conversation not found.');
        let chat = await temporary.get(owner(req), req.params.id) || await store.get(owner(req), req.params.id);
        if (chat && !chat.temporary && chat.lastRun?.state === 'running' && !runs.has(chat.lastRun.id) && store.recoverRun) {
            chat = await store.recoverRun(owner(req), chat._id, chat.lastRun.id) || chat;
        }
        if (!chat) throw new AtlasError(404, 'Conversation not found.');
        return chat;
    }
    const present = chat => ({ id: chat._id, title: chat.title, messages: chat.messages, updatedAt: chat.updatedAt, archived: chat.archived === true, temporary: chat.temporary === true,
        projectId: chat.projectId || null, ...(chat.lastRun ? { lastRun: chat.lastRun } : {}) });
    async function ownedProject(req, value) {
        if (value === undefined || value === null || value === '') return null;
        if (typeof value !== 'string' || !ID.test(value)) throw new AtlasError(400, 'Choose a valid project.');
        if (!req.account || !store.getProject) throw new AtlasError(401, 'Sign in to use projects.');
        const project = await store.getProject(owner(req), value);
        if (!project) throw new AtlasError(404, 'Project not found.');
        return project;
    }
    router.get('/conversations', route(async (req, res) => {
        const project = await ownedProject(req, req.query.projectId);
        res.json((await store.list(owner(req), req.query.archived === 'true', project?.id)).map(present));
    }));
    const createIpLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many new chats. Try again in a minute.' } });
    const createOwnerLimiter = rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: owner, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many new chats. Try again in a minute.' } });
    router.post('/conversations', createIpLimiter, createOwnerLimiter, express.json({ limit: '1kb' }), route(async (req, res) => {
        if (req.body?.temporary !== undefined && typeof req.body.temporary !== 'boolean') throw new AtlasError(400, 'Choose a normal or temporary chat.');
        const project = await ownedProject(req, req.body?.projectId);
        if (project && req.body?.temporary === true) throw new AtlasError(400, 'Temporary chats cannot belong to a project.');
        const identity = owner(req);
        if (creatingChats.has(identity)) throw new AtlasError(409, 'A new chat is already being created.');
        creatingChats.add(identity);
        try {
            const target = req.body?.temporary === true ? temporary : store;
            let chat = await target.create(identity, randomUUID());
            if (project) chat = await store.moveConversation(identity, chat._id, project.id) || chat;
            res.status(201).json(present(chat));
        } finally { creatingChats.delete(identity); }
    }));
    router.get('/conversations/:id', route(async (req, res) => {
        const chat = await conversation(req);
        res.json({ ...present(chat), run: active.get(keyFor(owner(req), chat._id)) || null });
    }));
    router.patch('/conversations/:id/project', express.json({ limit: '1kb' }), route(async (req, res) => {
        const chat = await conversation(req);
        if (!req.body || Object.keys(req.body).some(key => key !== 'projectId') || !Object.hasOwn(req.body, 'projectId')) {
            throw new AtlasError(400, 'Choose a project, or null to remove the chat from its project.');
        }
        if (chat.temporary) throw new AtlasError(400, 'Temporary chats cannot belong to a project.');
        const project = await ownedProject(req, req.body.projectId);
        if (!req.account) throw new AtlasError(401, 'Sign in to use projects.');
        const updated = await store.moveConversation(owner(req), chat._id, project?.id || null);
        if (!updated) throw new AtlasError(404, 'Conversation not found.');
        res.json(present(updated));
    }));
    router.patch('/conversations/:id', express.json({ limit: '1kb' }), route(async (req, res) => {
        const chat = await conversation(req);
        if (typeof req.body?.archived !== 'boolean' || Object.keys(req.body).some(key => key !== 'archived')) {
            throw new AtlasError(400, 'Choose whether to archive this conversation.');
        }
        if (active.has(keyFor(owner(req), chat._id))) throw new AtlasError(409, 'Stop the active reply before archiving this chat.');
        if (chat.temporary) throw new AtlasError(400, 'Temporary chats cannot be archived.');
        const updated = await store.archive(owner(req), chat._id, req.body.archived);
        if (!updated) throw new AtlasError(409, 'Stop the active reply before archiving this chat.');
        res.json(present(updated));
    }));
    router.delete('/conversations/:id', route(async (req, res) => {
        const chat = await conversation(req);
        const run = runs.get(active.get(keyFor(owner(req), chat._id)));
        if (run && !chat.temporary) throw new AtlasError(409, 'Stop the active reply before deleting this chat.');
        if (run) { run.controller.abort(new AtlasError(499, 'Temporary chat closed.')); await run.completion; }
        if (!await chatStore(chat).remove(owner(req), chat._id)) throw new AtlasError(409, 'Stop the active reply before deleting this chat.');
        try { require('./document-index').releaseDocumentContext(owner(req), chat._id); } catch { /* Optional v2 cache. */ }
        res.sendStatus(204);
    }));

    const runLimiter = rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: owner,
        standardHeaders: 'draft-8', legacyHeaders: false,
        message: { error: 'Too many messages. Wait a minute and try again.' } });
    router.post('/conversations/:id/messages', runLimiter, upload.single('file'), route(async (req, res) => {
        if (draining) throw new AtlasError(503, 'Atlas is restarting. Your draft is retained; try again shortly.');
        const chat = await conversation(req);
        const ownerId = owner(req);
        if (chat.archived) throw new AtlasError(409, 'Restore this conversation before sending another message.');
        const activeKey = keyFor(ownerId, chat._id);
        const input = normalizeInput(req.body || {}, req.file);
        if (input.documentIds.length && !req.account) throw new AtlasError(401, 'Sign in to use your document library.');
        if (input.documentIds.length && req.file) throw new AtlasError(400, 'Attach a new file or choose library documents, not both.');
        const existing = chat.messages.find(message => message.id === input.clientId);
        if (existing) return res.json({ saved: true });
        const activeRun = runs.get(active.get(activeKey));
        if (activeRun?.input.clientId === input.clientId) return res.status(202).json({ run: activeRun.id });
        if (activeRun) throw new AtlasError(409, 'This conversation already has a reply in progress.');
        if (chat.messages.length >= MAX_MESSAGES) throw new AtlasError(409, 'This conversation is full. Start a new chat to continue.');
        if (active.size >= maxActive || [...active.values()].some(id => runs.get(id)?.owner === ownerId)) {
            throw new AtlasError(429, 'Atlas is busy. Try again shortly.', 10);
        }
        const previous = chat.messages.findLast(message => message.role === 'assistant' && message.report?.sources?.length)?.report;
        let prior = previous;
        if (input.refresh) {
            const answer = chat.messages.find(message => message.id === input.refresh && message.role === 'assistant');
            const original = chat.messages.find(message => message.id === answer?.replyTo && message.role === 'user');
            if (!original || !['jobs', 'marketplace', 'research', 'chat'].includes(answer?.report?.kind)) throw new AtlasError(400, 'This answer cannot be refreshed.');
            Object.assign(input, { text: original.text, mode: answer.report.kind, filters: original.filters || {}, depth: original.depth || 'quick' });
            prior = answer.report;
        }
        const project = !chat.temporary && chat.projectId && req.account && store.getProject ? await store.getProject(ownerId, chat.projectId) : null;
        const documents = [];
        for (const documentId of input.documentIds) {
            const doc = await store.documentPages(ownerId, documentId);
            if (!doc) throw new AtlasError(404, 'A selected document is no longer in your library.');
            documents.push(doc);
        }
        // In a project, a document-style question with nothing attached can use the project's own library files.
        if (!documents.length && !req.file && !input.refresh && project && store.listDocuments && documentRequest.test(input.text) &&
            !prior?.sources?.some(source => !source.url)) {
            const words = new Set(input.text.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
            const candidates = await store.listDocuments(ownerId, project.id);
            const best = candidates.map(doc => ({ doc, score: (doc.title.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(word => words.has(word)).length }))
                .sort((a, b) => b.score - a.score)[0];
            const picked = best && (best.score > 0 || candidates.length === 1) ? await store.documentPages(ownerId, best.doc.id) : null;
            if (picked) documents.push(picked);
        }
        const hasDocument = Boolean(req.file) || documents.length > 0;
        let kind = intent(input.text, input.mode, hasDocument, prior);
        let resolvedContext;
        if (intelligenceV2) {
            const resolved = require('./intelligence-context').resolveConversation(input, chat.messages, { hasFile: hasDocument });
            Object.assign(input, resolved.input, { intelligenceV2: true, task: resolved.task }); kind = resolved.kind;
            if (!input.refresh) prior = resolved.prior; resolvedContext = resolved.context;
        }
        if (documents.length && !input.refresh) kind = 'pdf';
        const authorize = async requestedKind => {
            enforceControls({ user: req.account, input, kind: requestedKind, hasFile: hasDocument, reusesEvidence: canReuseEvidence(input, prior, requestedKind) });
            if (store.getSettings && ['jobs', 'marketplace', 'research'].includes(requestedKind) && !canReuseEvidence(input, prior, requestedKind) && !(await store.getSettings()).researchEnabled) throw new AtlasError(403, 'Live research is currently paused by the site owner.');
        };
        enforceControls({ user: req.account, input, kind, hasFile: hasDocument, reusesEvidence: canReuseEvidence(input, prior, kind) });
        if (req.file) checkUpload(req.file, AtlasError);
        if (store.getSettings && ['jobs', 'marketplace', 'research'].includes(kind) &&
            !canReuseEvidence(input, prior, kind) && !(await store.getSettings()).researchEnabled) {
            throw new AtlasError(403, 'Live research is currently paused by the site owner.');
        }
        if (kind === 'marketplace' && /\b(?:ship|deliver|shipping|delivery)\b/i.test(input.text) &&
            !input.filters['delivery country'] && /\b(?:ship|deliver)\s+to\s+(?:me|my (?:area|country|address))\b/i.test(input.text)) {
            return res.status(422).json({ error: 'Which country should the seller deliver to?', clarification: { mode: 'marketplace', field: 'delivery country' } });
        }
        if (kind === 'pdf' && !hasDocument && !prior?.sources?.some(source => !source.url)) throw new AtlasError(400, 'Attach a document to continue.');
        if (!chat.temporary && req.account && store.audit) {
            await store.audit({ actor: ownerId, action: 'research.requested', target: chat._id,
                note: input.text, createdAt: new Date().toISOString() });
        }
        clients.ready(canReuseEvidence(input, prior, kind) ? 'chat' : kind, input.depth);
        const id = randomUUID();
        if (active.size >= maxActive || [...active.values()].some(value => runs.get(value)?.owner === ownerId)) {
            throw new AtlasError(429, 'Atlas is busy. Try again shortly.', 10);
        }
        const userMessage = {
            id: input.clientId, role: 'user', text: input.text, filters: input.filters, depth: input.depth,
            mode: kind, ...(input.task ? { task: input.task } : {}), attachment: req.file ? clean(req.file.originalname, 120) : '',
            ...(documents.length ? { documents: documents.map(doc => ({ id: doc.id, title: doc.title })) } : {}), createdAt: new Date().toISOString()
        };
        const controller = new AbortController();
        let finishRun;
        const completion = new Promise(resolve => { finishRun = resolve; });
        const run = { id, owner: ownerId, conversation: chat._id, state: 'running', completion,
            stage: 'Preparing the reply', started: Date.now(), input, userMessage, controller, listeners: new Set() };
        const emit = (event, data) => { for (const listener of run.listeners) listener(event, data); };
        runs.set(id, run);
        active.set(activeKey, id);
        try {
            if (!await chatStore(chat).lock(ownerId, chat._id, id)) throw new AtlasError(409, 'This conversation already has a reply in progress.');
            if (chatStore(chat).beginRun && !await chatStore(chat).beginRun(ownerId, chat._id, id, chat.messages.length ? chat.title : clean(input.text, 70), userMessage)) throw new AtlasError(409, 'This message could not be saved. Reopen the chat and try again.');
        } catch (error) {
            active.delete(activeKey);
            runs.delete(id);
            finishRun();
            throw error;
        }
        res.status(202).json({ run: id });
        let partialReport;
        const timer = setTimeout(() => controller.abort(new AtlasError(504, 'Atlas reached the research time limit.')),
            kind === 'chat' ? profileFor(input.depth).chatMs : LIMITS[input.depth].ms);
        const context = resolvedContext || conversationContext(chat.messages, input.depth);
        try {
            const memoryState = !chat.temporary && req.account && store.memoryState ? await store.memoryState(req.account._id) : null;
            const memories = memoryState?.enabled ? relevantMemories(memoryState.memories, input.text) : [];
            const report = await research({ input, kind, prior, context, history: chat.messages, ownerId, conversationId: chat._id, memories, authorize, file: req.file, clients, signal: controller.signal,
                instructions: project?.instructions || '', documents,
                loadDocument: req.account ? documentId => store.documentPages(ownerId, documentId) : undefined,
                saveDocument: req.account && !chat.temporary && store.saveDocument ? doc => store.saveDocument(ownerId, { ...doc, bytes: req.file.size, ...(project ? { projectId: project.id } : {}) }) : undefined,
                stage: value => { run.stage = value; emit('stage', value); },
                partial: value => { partialReport = value; emit('sources', value.sources.length); } });
            controller.signal.throwIfAborted();
            const latestAccount = req.account ? await store.userById(req.account._id) : null;
            if (latestAccount?.parental?.enabled && latestAccount.parental.contentFilter && explicitContent.test(JSON.stringify(report))) {
                partialReport = null;
                throw new AtlasError(403, 'This reply was blocked by this account’s explicit-content filter.');
            }
            run.report = report;
            run.state = 'completed';
        } catch (error) {
            const reason = controller.signal.aborted ? controller.signal.reason : error;
            run.state = reason.status === 499 ? 'cancelled' : partialReport?.sources.length ? 'partial' : 'failed';
            run.error = reason instanceof AtlasError ? reason.message : 'Atlas could not finish this reply. Try again.';
            run.retryAfter = reason.retryAfter || 0;
            if (partialReport?.sources.length) run.report = { ...partialReport, text: run.error };
        } finally {
            clearTimeout(timer);
            try {
                const messages = run.report ? [userMessage, {
                    id, role: 'assistant', replyTo: userMessage.id, text: run.report.text,
                    report: run.report, state: run.state, createdAt: new Date().toISOString()
                }] : [];
                const title = chat.messages.length ? chat.title : clean(input.text, 70);
                if (!await chatStore(chat).finish(ownerId, chat._id, id, title, messages, { id, messageId: userMessage.id, state: run.state, ...(run.error ? { error: run.error } : {}), finishedAt: new Date().toISOString() })) throw new Error('Atlas run lock lost');
            } catch {
                run.error = 'The reply could not be saved. It is available in this view until you leave.';
                run.state = run.report ? 'partial' : 'failed';
            }
            run.finished = true;
            active.delete(activeKey);
            emit('done', runStatus(run));
            run.listeners.clear();
            finishRun();
            setTimeout(() => runs.delete(id), 10 * 60_000).unref();
        }
    }));

    function findRun(req) {
        const run = runs.get(req.params.run);
        if (!run || run.owner !== owner(req)) throw new AtlasError(404, 'Run not found. Reopen the conversation for saved replies.');
        return run;
    }
    function runStatus(run) {
        return { id: run.id, state: run.finished ? run.state : 'running', stage: run.stage, started: run.started,
            userMessage: run.userMessage, report: run.finished ? run.report : undefined,
            error: run.finished ? run.error : undefined, retryAfter: run.finished ? run.retryAfter : undefined };
    }
    router.get('/runs/:run', route((req, res) => {
        res.json(runStatus(findRun(req)));
    }));
    // Server-sent progress: stage changes and source counts arrive as they happen; the client falls back to polling.
    router.get('/runs/:run/events', route((req, res) => {
        const run = findRun(req);
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        const send = (event, data) => res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
        if (run.finished) {
            send('done', runStatus(run));
            return res.end();
        }
        send('snapshot', runStatus(run));
        const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
        const listener = (event, data) => {
            send(event, data);
            if (event === 'done') res.end();
        };
        run.listeners.add(listener);
        res.on('close', () => {
            clearInterval(heartbeat);
            run.listeners.delete(listener);
        });
    }));
    router.delete('/runs/:run', route((req, res) => {
        const run = findRun(req);
        if (!run.finished) run.controller.abort(new AtlasError(499, 'Stopped by you.'));
        res.sendStatus(202);
    }));
    router.use((error, req, res, next) => {
        req.atlasMutationDone?.();
        if (res.headersSent) return next(error);
        if (error instanceof multer.MulterError) return res.status(400).json({ error: 'Upload one file under 5 MB.' });
        if (error instanceof AtlasError) {
            if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
            return res.status(error.status).json({ error: error.message, retryAfter: error.retryAfter });
        }
        return res.status(503).json({ error: 'Atlas is temporarily unavailable.' });
    });
    router.shutdown = async () => {
        draining = true;
        const pending = [...runs.values()].filter(run => !run.finished);
        for (const run of pending) run.controller.abort(new AtlasError(503, 'Atlas is restarting. Your draft and available evidence are retained.'));
        await Promise.allSettled(pending.map(run => run.completion));
        temporary.close();
    };
    router.ownerPage = route(async (req, res) => {
        store.ready();
        await accounts.attach(req);
        accounts.requireOwner(req);
        res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' });
        res.sendFile(require('node:path').resolve(__dirname, 'views/admin.html'));
    });
    return router;
}

module.exports = { createAtlasRouter };
