const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { createLocalStore } = require('../atlas/local-store');
const { createAtlasRouter } = require('../atlas/router');
const { createTemporaryStore, IDLE } = require('../atlas/temporary-store');
const { relevantMemories } = require('../atlas/memory');
const { hashPassword } = require('../atlas/accounts');
const { AtlasError } = require('../atlas/research');

async function fixture(t, complete = async () => ({ content: 'A fixture answer.', tokens: 4 })) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-v2-persistence-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const filename = path.join(folder, 'store.json'), store = createLocalStore(filename), password = 'v2-fixture-password-42';
    const users = [];
    for (let i = 0; i < 2; i++) users.push(await store.createUser({ _id: randomUUID(), email: 'member' + i + '@example.test', passwordHash: await hashPassword(password), emailVerifiedAt: new Date().toISOString() }));
    const router = createAtlasRouter({ store, env: { SESSION_SECRET: 'v2-persistence-test-secret' }, clients: { ready() {}, complete } });
    const app = express(); app.use(express.json()); app.use('/api/atlas', router);
    const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => { await router.shutdown(); await new Promise(resolve => server.close(resolve)); });
    const base = 'http://127.0.0.1:' + server.address().port + '/api/atlas';
    function client() {
        const cookies = new Map();
        return async (url, body, method) => {
            const response = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') }, ...(body ? { body: JSON.stringify(body) } : {}) });
            for (const cookie of response.headers.getSetCookie()) { const [key, ...value] = cookie.split(';')[0].split('='); if (value.join('=')) cookies.set(key, value.join('=')); else cookies.delete(key); }
            return { status: response.status, data: await response.json().catch(() => null) };
        };
    }
    async function login(index = 0) { const request = client(); assert.equal((await request('/auth/login', { email: users[index].email, password })).status, 200); return request; }
    async function finished(request, id) { for (let i = 0; i < 100; i++) { const result = await request('/runs/' + id); if (result.data?.state !== 'running') return result; await new Promise(resolve => setTimeout(resolve, 5)); } throw new Error('Fixture run timed out'); }
    return { store, filename, users, client, login, finished };
}

test('approved memories start disabled, reject secrets, remain account scoped, and persist edits/deletion', async t => {
    const f = await fixture(t), first = await f.login(), second = await f.login(1);
    assert.equal((await f.client()('/account/memories')).status, 401);
    assert.deepEqual((await first('/account/memories')).data, { enabled: false, memories: [], suggestions: [] });
    assert.equal((await first('/account/memories', { text: 'I prefer concise replies.', approved: true })).status, 409);
    assert.equal((await first('/account/memories', { enabled: true }, 'PATCH')).status, 200);
    assert.equal((await first('/account/memories', { text: 'My password is unsafe.', approved: true })).status, 400);
    assert.equal((await first('/account/memories', { text: 'I prefer concise replies.' })).status, 400);
    const memory = (await first('/account/memories', { text: 'I prefer concise replies.', approved: true })).data.memory;
    assert.equal((await second('/account/memories/' + memory.id, { text: 'Overwrite another account', approved: true }, 'PATCH')).status, 404);
    assert.equal((await second('/account/memories/' + memory.id, null, 'DELETE')).status, 404);
    assert.equal((await second('/account/memories')).data.memories.length, 0);
    assert.equal((await first('/account/memories/' + memory.id, { text: 'I prefer short answers with examples.', approved: true }, 'PATCH')).status, 200);
    const reopened = createLocalStore(f.filename);
    assert.equal((await reopened.memoryState(f.users[0]._id)).memories[0].text, 'I prefer short answers with examples.');
    assert.equal((await first('/account/export')).data.memories.memories[0].id, memory.id);
    assert.equal(relevantMemories((await reopened.memoryState(f.users[0]._id)).memories, 'Explain asynchronous code').length, 1);
    assert.equal((await first('/account/memories', { enabled: false }, 'PATCH')).data.enabled, false);
    assert.equal((await first('/account/memories/' + memory.id, null, 'DELETE')).status, 204);
    assert.equal((await first('/account/memories')).data.memories.length, 0);
});

test('memory cap is atomic in the local store and explicit remember messages suggest but never save', async t => {
    const f = await fixture(t), request = await f.login(), id = f.users[0]._id;
    await f.store.setMemoryEnabled(id, true);
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => f.store.saveMemory(id, 'Preferred example ' + i)));
    assert.equal(results.filter(Boolean).length, 50);
    const chat = (await request('/conversations', {})).data;
    const submitted = await request('/conversations/' + chat.id + '/messages', { text: 'Remember that I am learning JavaScript', clientId: randomUUID() });
    await f.finished(request, submitted.data.run);
    const state = (await request('/account/memories')).data;
    assert.equal(state.memories.length, 50);
    assert.equal(state.suggestions[0].text, 'I am learning JavaScript');
});

test('temporary transcripts never reach durable history, moderation, suggestions, or exports and close on logout', async t => {
    const f = await fixture(t), request = await f.login(), other = await f.login(1);
    const chat = (await request('/conversations', { temporary: true })).data;
    assert.equal(chat.temporary, true);
    const submitted = await request('/conversations/' + chat.id + '/messages', { text: 'Remember that I like temporary fixtures', clientId: randomUUID() });
    assert.equal((await f.finished(request, submitted.data.run)).data.state, 'completed');
    assert.equal((await request('/conversations/' + chat.id)).data.messages.length, 2);
    assert.equal((await other('/conversations/' + chat.id)).status, 404);
    assert.deepEqual((await request('/conversations')).data, []);
    assert.equal((await f.store.adminConversations()).conversations.length, 0);
    assert.equal((await f.store.listAllConversations('account:' + f.users[0]._id)).length, 0);
    assert.equal((await f.store.listAudit()).some(entry => entry.note.includes('temporary fixtures')), false);
    assert.equal((await fs.readFile(f.filename, 'utf8')).includes('temporary fixtures'), false);
    assert.equal((await request('/auth/logout', {})).status, 204);
    const fresh = await f.login(); assert.equal((await fresh('/conversations/' + chat.id)).status, 404);
});

test('submitted prompts survive provider failures and restart recovery without duplicate messages', async t => {
    let release; const waiting = new Promise(resolve => { release = resolve; });
    const f = await fixture(t, async () => { await waiting; throw new AtlasError(502, 'Fixture provider failure'); });
    const request = await f.login(), chat = (await request('/conversations', {})).data, clientId = randomUUID();
    const submitted = await request('/conversations/' + chat.id + '/messages', { text: 'A prompt to preserve', clientId });
    const running = (await request('/conversations/' + chat.id)).data;
    assert.equal(running.messages[0].text, 'A prompt to preserve'); assert.equal(running.lastRun.state, 'running');
    const reopened = createLocalStore(f.filename), owner = 'account:' + f.users[0]._id;
    assert.equal((await reopened.get(owner, chat.id)).messages.length, 1);
    const recovered = await reopened.recoverRun(owner, chat.id); assert.equal(recovered.lastRun.state, 'interrupted');
    release(); const result = await f.finished(request, submitted.data.run); assert.equal(result.data.state, 'failed');
    const saved = (await request('/conversations/' + chat.id)).data;
    assert.equal(saved.messages.length, 1); assert.equal(saved.lastRun.state, 'failed');
    assert.equal((await request('/conversations/' + chat.id + '/messages', { text: 'A prompt to preserve', clientId })).data.saved, true);
});

test('temporary store expires after idle time, is bounded, and removes private state on closure', async () => {
    let now = 0; const removed = []; const store = createTemporaryStore({ clock: () => now, onExpire: chat => removed.push(chat._id) });
    try {
        for (let i = 0; i < 3; i++) await store.create('owner', 'temporary-' + i);
        await assert.rejects(store.create('owner', 'overflow'), { status: 429 });
        now = IDLE + 1; assert.equal(await store.get('owner', 'temporary-0'), null); assert.equal(removed.length, 3);
        await store.create('owner', 'next'); store.clearOwner('owner'); assert.equal(await store.get('owner', 'next'), null);
    } finally { store.close(); }
});

test('abandoned guest chats expire and empty guest creation is capped', async t => {
    const f = await fixture(t), owner = 'guest:' + randomUUID();
    for (let i = 0; i < 5; i++) await f.store.create(owner, randomUUID());
    await assert.rejects(f.store.create(owner, randomUUID()), { status: 429 });
    const data = JSON.parse(await fs.readFile(f.filename, 'utf8'));
    const first = Object.values(data.chats).find(chat => chat.owner === owner);
    assert.ok(new Date(first.expiresAt).getTime() > Date.now());
    first.expiresAt = new Date(Date.now() - 1).toISOString();
    await fs.writeFile(f.filename, JSON.stringify(data));
    const reopened = createLocalStore(f.filename);
    assert.equal(await reopened.get(owner, first._id), null);
    assert.equal((await reopened.list(owner)).length, 4);
    await reopened.create(owner, randomUUID());
    assert.equal((await reopened.list(owner)).length, 5);
});
