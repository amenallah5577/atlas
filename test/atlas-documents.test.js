const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const express = require('express');
const JSZip = require('jszip');
const { createLocalStore } = require('../atlas/local-store');
const { createAtlasRouter } = require('../atlas/router');
const { hashPassword } = require('../atlas/accounts');
const { AtlasError } = require('../atlas/research');
const { parseDocument, checkUpload } = require('../atlas/documents');

async function docx(paragraphs) {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        paragraphs.map(text => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>').join('') + '</w:body></w:document>');
    return zip.generateAsync({ type: 'nodebuffer' });
}
const file = (name, content) => ({ originalname: name, buffer: Buffer.isBuffer(content) ? content : Buffer.from(content), size: Buffer.byteLength(content) });

test('Word, text, Markdown and CSV files become labeled sections', async () => {
    const word = await parseDocument(file('Plan.docx', await docx(['The launch budget is 4200 dinars.', 'Hiring starts in March.'])), { AtlasError });
    assert.equal(word.type, 'docx');
    assert.equal(word.pages[0].label, 'Section 1');
    assert.match(word.pages[0].text, /launch budget is 4200 dinars[\s\S]*Hiring starts in March/);

    const long = await parseDocument(file('notes.txt', Array.from({ length: 4 }, (_, i) => 'Paragraph ' + i + ' ' + 'word '.repeat(300)).join('\n\n')), { AtlasError });
    assert.ok(long.pages.length >= 2);
    assert.ok(long.pages.every(page => page.text.length <= 3000 + 2));

    const markdown = await parseDocument(file('guide.md', '# Setup\n\nInstall Node.\n\n## Usage\n\nRun npm start.'), { AtlasError });
    assert.deepEqual(markdown.pages.map(page => page.label), ['Section 1 · Setup', 'Section 2 · Usage']);

    const rows = ['name,price', ...Array.from({ length: 45 }, (_, i) => 'item' + i + ',' + i)].join('\n');
    const csv = await parseDocument(file('prices.csv', rows), { AtlasError });
    assert.deepEqual(csv.pages.map(page => page.label), ['Rows 1–40', 'Rows 41–45']);
    assert.ok(csv.pages[1].text.startsWith('name,price\nitem40,40'));
});

test('uploads with the wrong signature, encoding or type are rejected', async () => {
    assert.throws(() => checkUpload(file('fake.pdf', 'not a pdf'), AtlasError), { status: 400 });
    assert.throws(() => checkUpload(file('fake.docx', '%PDF-1.4'), AtlasError), { status: 400 });
    assert.throws(() => checkUpload(file('bad.txt', Buffer.from([0xff, 0xfe, 0x00])), AtlasError), { status: 400 });
    assert.throws(() => checkUpload(file('virus.exe', 'MZ'), AtlasError), { status: 400 });
    assert.equal(checkUpload(file('ok.md', '# Hi'), AtlasError), 'md');
    await assert.rejects(parseDocument(file('nul.txt', 'a\0b'), { AtlasError }), { status: 400 });
    await assert.rejects(parseDocument(file('huge.csv', 'h\n' + Array.from({ length: 40 * 151 }, (_, i) => 'r' + i).join('\n')), { AtlasError }), { status: 400 });
});

const budget = 'The quarterly budget for Atlas is 4200 dinars, approved by the finance team in January.';
async function fixture(t) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-documents-'));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    const filename = path.join(folder, 'store.json'), store = createLocalStore(filename), password = 'documents-fixture-password-42';
    const users = [];
    for (let i = 0; i < 2; i++) users.push(await store.createUser({ _id: randomUUID(), email: 'docs' + i + '@example.test', passwordHash: await hashPassword(password), emailVerifiedAt: new Date().toISOString() }));
    const complete = async () => ({ content: JSON.stringify({ answer: [{ text: 'The quarterly budget for Atlas is 4200 dinars.', cites: [{ source: 1, passage: 1, quote: 'The quarterly budget for Atlas is 4200 dinars' }] }],
        followUps: [], findings: [], listings: [], assessments: [] }), tokens: 4 });
    const router = createAtlasRouter({ store, env: { SESSION_SECRET: 'documents-test-secret' }, clients: { ready() {}, complete } });
    const app = express(); app.use(express.json()); app.use('/api/atlas', router);
    const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    t.after(async () => { await router.shutdown(); await new Promise(resolve => server.close(resolve)); });
    const base = 'http://127.0.0.1:' + server.address().port + '/api/atlas';
    function client() {
        const cookies = new Map();
        return async (url, body, method) => {
            const form = body instanceof FormData;
            const headers = { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '), ...(form || !body ? {} : { 'Content-Type': 'application/json' }) };
            const response = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers, ...(body ? { body: form ? body : JSON.stringify(body) } : {}) });
            for (const cookie of response.headers.getSetCookie()) { const [key, ...value] = cookie.split(';')[0].split('='); if (value.join('=')) cookies.set(key, value.join('=')); else cookies.delete(key); }
            return { status: response.status, data: await response.json().catch(() => null) };
        };
    }
    async function login(index = 0) { const request = client(); assert.equal((await request('/auth/login', { email: users[index].email, password })).status, 200); return request; }
    async function finished(request, id) { for (let i = 0; i < 200; i++) { const result = await request('/runs/' + id); if (result.data?.state !== 'running') return result; await new Promise(resolve => setTimeout(resolve, 5)); } throw new Error('Fixture run timed out'); }
    return { store, filename, users, client, login, finished };
}
function upload(name, content, fields = {}) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    form.set('file', new Blob([content]), name);
    return form;
}

test('library documents are reused across chats by id and stay private to their owner', async t => {
    const f = await fixture(t), first = await f.login(), second = await f.login(1);
    assert.equal((await f.client()('/documents', upload('budget.txt', budget))).status, 401);
    assert.equal((await first('/documents', upload('fake.pdf', 'no signature'))).status, 400);
    const added = await first('/documents', upload('budget.txt', budget));
    assert.equal(added.status, 201);
    const doc = added.data.document;
    assert.equal(doc.type, 'txt');
    assert.deepEqual((await first('/documents')).data.documents.map(item => item.id), [doc.id]);
    assert.deepEqual((await second('/documents')).data.documents, []);

    const chat = (await first('/conversations', {})).data;
    const ask = documentIds => ({ text: 'What is the quarterly budget?', mode: 'auto', depth: 'quick', clientId: randomUUID(), documentIds: JSON.stringify(documentIds) });
    assert.equal((await first('/conversations/' + chat.id + '/messages', ask(['zz']))).status, 400);
    const run = (await first('/conversations/' + chat.id + '/messages', ask([doc.id]))).data.run;
    assert.equal((await f.finished(first, run)).data.state, 'completed');
    const saved = (await first('/conversations/' + chat.id)).data;
    assert.deepEqual(saved.messages[0].documents, [{ id: doc.id, title: 'budget.txt' }]);
    const report = saved.messages[1].report;
    assert.equal(report.kind, 'pdf');
    assert.equal(report.text, 'The quarterly budget for Atlas is 4200 dinars.');
    assert.equal(report.sources[0].documentId, doc.id);
    assert.equal(report.sources[0].passages[0].label, 'Section 1');

    const otherChat = (await second('/conversations', {})).data;
    assert.equal((await second('/conversations/' + otherChat.id + '/messages', ask([doc.id]))).status, 404);
    assert.equal((await second('/documents/' + doc.id, null, 'DELETE')).status, 404);
    assert.equal((await first('/documents/' + doc.id, null, 'DELETE')).status, 204);
    assert.equal((await first('/conversations/' + chat.id + '/messages', ask([doc.id]))).status, 404);
});

test('files attached in an account chat join the library inside its project; guest files stay in memory', async t => {
    const f = await fixture(t), first = await f.login(), guest = f.client();
    const project = (await first('/projects', { name: 'Finance', instructions: '' })).data.project;
    const chat = (await first('/conversations', { projectId: project.id })).data;
    const run = (await first('/conversations/' + chat.id + '/messages', upload('budget.md', '# Budget\n\n' + budget, { text: 'Summarize the budget', clientId: randomUUID() }))).data.run;
    assert.equal((await f.finished(first, run)).data.state, 'completed');
    const library = (await first('/documents?projectId=' + project.id)).data.documents;
    assert.equal(library.length, 1);
    assert.equal(library[0].type, 'md');
    assert.equal(library[0].projectId, project.id);

    // A new chat in the same project can ask about the document without attaching it again.
    const next = (await first('/conversations', { projectId: project.id })).data;
    const again = (await first('/conversations/' + next.id + '/messages', { text: 'What does the budget document say?', mode: 'auto', depth: 'quick', clientId: randomUUID() })).data.run;
    assert.equal((await f.finished(first, again)).data.state, 'completed');
    const reply = (await first('/conversations/' + next.id)).data.messages[1].report;
    assert.equal(reply.sources[0].documentId, library[0].id);

    const guestChat = (await guest('/conversations', {})).data;
    const guestRun = (await guest('/conversations/' + guestChat.id + '/messages', upload('budget.txt', budget, { text: 'Summarize', clientId: randomUUID() }))).data.run;
    assert.equal((await f.finished(guest, guestRun)).data.state, 'completed');
    assert.equal((await guest('/documents')).status, 401);
    const stored = Object.values(JSON.parse(await fs.readFile(f.filename, 'utf8')).documents);
    assert.equal(stored.length, 1);
    assert.ok(stored.every(doc => doc.owner.startsWith('account:')), 'guest uploads are never written to the library');
});
