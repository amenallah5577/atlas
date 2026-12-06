'use strict';
const { createHash } = require('node:crypto');
const documents = new Map();
const TTL = 30 * 60_000, MAX_BYTES = 20 * 1024 * 1024, MAX_DOCUMENTS = 100;
const key = (owner, conversation, id) => JSON.stringify([owner, conversation, id]);
function prune(now = Date.now()) { for (const [id, record] of documents) if (now - record.touched >= TTL) documents.delete(id); }
const expiryTimer = setInterval(() => prune(), 60_000);
expiryTimer.unref();
function rememberDocument(owner, conversation, file, pages, now = Date.now()) {
    if (!owner || !conversation) return '';
    prune(now);
    const id = createHash('sha256').update(file.buffer).digest('hex').slice(0, 32);
    const stored = pages.map(page => ({ num: page.num, ...(page.label ? { label: page.label } : {}), text: String(page.text).slice(0, 100_000) }));
    const bytes = Buffer.byteLength(JSON.stringify(stored));
    if (bytes > MAX_BYTES) return '';
    while (documents.size >= MAX_DOCUMENTS || [...documents.values()].reduce((sum, record) => sum + record.bytes, 0) + bytes > MAX_BYTES) {
        const oldest = [...documents].sort((a, b) => a[1].touched - b[1].touched)[0]; if (!oldest) break; documents.delete(oldest[0]);
    }
    documents.set(key(owner, conversation, id), { id, pages: stored, bytes, touched: now });
    return id;
}
function documentPages(owner, conversation, id, now = Date.now()) { prune(now); const record = documents.get(key(owner, conversation, id)); if (!record) return null; record.touched = now; return record.pages; }
function releaseDocumentContext(owner, conversation) { for (const id of documents.keys()) { const [recordOwner, recordConversation] = JSON.parse(id); if (recordOwner === owner && (conversation === undefined || recordConversation === conversation)) documents.delete(id); } }
module.exports = { rememberDocument, documentPages, releaseDocumentContext, TTL };
