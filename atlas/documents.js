'use strict';
const express = require('express');
const multer = require('multer');
const { createHash } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');

const TYPES = { pdf: 'PDF', docx: 'Word document', txt: 'Text file', md: 'Markdown file', markdown: 'Markdown file', csv: 'CSV file' };
const SECTION = 3000, MAX_SECTIONS = 150, MAX_TEXT = 2 * 1024 * 1024, CSV_ROWS = 40;
const DOCUMENT_ID = /^[0-9a-f]{32}$/;

function documentType(name) {
    const extension = /\.([a-z]+)$/i.exec(String(name || ''))?.[1]?.toLowerCase();
    return Object.hasOwn(TYPES, extension) ? (extension === 'markdown' ? 'md' : extension) : '';
}
const documentId = buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 32);

// Groups paragraphs into sections of about SECTION characters; Markdown also starts a new section at each heading.
function sections(text, markdown) {
    const result = [];
    let current = '', heading = '';
    const flush = () => {
        if (current.trim()) result.push({ text: current.trim(), heading });
        current = '';
    };
    for (const paragraph of text.split(/\n\s*\n/)) {
        const title = markdown && /^\s*#{1,6}\s+(.+)/.exec(paragraph)?.[1];
        if (title) { flush(); heading = title.trim().slice(0, 60); }
        if (current && current.length + paragraph.length > SECTION) flush();
        for (let start = 0; start < paragraph.length; start += SECTION) {
            const piece = paragraph.slice(start, start + SECTION);
            if (current && current.length + piece.length > SECTION) flush();
            current += (current ? '\n\n' : '') + piece;
        }
    }
    flush();
    return result.map((section, index) => ({ num: index + 1, label: 'Section ' + (index + 1) + (section.heading ? ' · ' + section.heading : ''), text: section.text }));
}

function csvSections(text) {
    const lines = text.split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) return [];
    const [header, ...rows] = lines;
    const result = [];
    for (let start = 0; start < rows.length; start += CSV_ROWS) {
        const block = rows.slice(start, start + CSV_ROWS);
        result.push({ num: result.length + 1, label: 'Rows ' + (start + 1) + '–' + (start + block.length), text: header + '\n' + block.join('\n') });
    }
    return result;
}

/**
 * Turns an uploaded file into labeled sections ({ num, label, text }).
 * PDFs keep one section per page; other types are split so each citation points to a findable part of the file.
 */
async function parseDocument(file, { signal, AtlasError }) {
    const type = documentType(file.originalname);
    if (!type) throw new AtlasError(400, 'Attach a PDF, Word (.docx), text, Markdown or CSV file.');
    const buffer = file.buffer;
    let pages;
    if (type === 'pdf') {
        if (buffer.subarray(0, 1024).indexOf('%PDF-') < 0) throw new AtlasError(400, 'Choose a valid PDF.');
        const { PDFParse } = require('pdf-parse');
        const parser = new PDFParse({ data: new Uint8Array(buffer) });
        const abort = () => { parser.destroy().catch(() => {}); };
        signal?.addEventListener('abort', abort, { once: true });
        try {
            signal?.throwIfAborted();
            const info = await parser.getInfo();
            if (info.total > MAX_SECTIONS) throw new AtlasError(400, 'Choose a PDF with 150 pages or fewer.');
            pages = (await parser.getText()).pages.map(page => ({ num: page.num, label: 'Page ' + page.num, text: String(page.text) }));
        } catch (error) {
            if (error instanceof AtlasError || signal?.aborted) throw error;
            throw new AtlasError(422, 'Atlas could not read that PDF.');
        } finally {
            signal?.removeEventListener('abort', abort);
            if (!signal?.aborted) await parser.destroy().catch(() => {});
        }
    } else if (type === 'docx') {
        if (buffer.subarray(0, 4).toString('latin1') !== 'PK\x03\x04') throw new AtlasError(400, 'Choose a valid Word (.docx) file.');
        let text;
        try { text = (await require('mammoth').extractRawText({ buffer })).value; }
        catch { throw new AtlasError(422, 'Atlas could not read that Word document.'); }
        signal?.throwIfAborted();
        pages = sections(String(text || ''), false);
    } else {
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, ''); }
        catch { throw new AtlasError(400, 'Text, Markdown and CSV files must be UTF-8 encoded.'); }
        if (text.includes('\0')) throw new AtlasError(400, 'That file is not plain text.');
        pages = type === 'csv' ? csvSections(text) : sections(text, type === 'md');
    }
    pages = pages.filter(page => page.text.trim());
    if (!pages.length) throw new AtlasError(422, type === 'pdf' ? 'No readable text was found. Try a text-based PDF.' : 'No readable text was found in that file.');
    if (pages.length > MAX_SECTIONS) throw new AtlasError(400, 'That file is too long. Split it into parts of 150 sections or fewer.');
    if (Buffer.byteLength(JSON.stringify(pages)) > MAX_TEXT) throw new AtlasError(400, 'That file has too much text. Upload a shorter document.');
    return { id: documentId(buffer), type, title: String(file.originalname).trim().replace(/\s+/g, ' ').slice(0, 120), pages };
}

// Cheap checks before a run starts, so a wrong file fails immediately instead of after the reply begins.
function checkUpload(file, AtlasError) {
    const type = documentType(file.originalname);
    if (!type) throw new AtlasError(400, 'Attach a PDF, Word (.docx), text, Markdown or CSV file.');
    if (type === 'pdf' && file.buffer.subarray(0, 1024).indexOf('%PDF-') < 0) throw new AtlasError(400, 'Choose a valid PDF.');
    if (type === 'docx' && file.buffer.subarray(0, 4).toString('latin1') !== 'PK\x03\x04') throw new AtlasError(400, 'Choose a valid Word (.docx) file.');
    if (['txt', 'md', 'csv'].includes(type)) {
        try { new TextDecoder('utf-8', { fatal: true }).decode(file.buffer); }
        catch { throw new AtlasError(400, 'Text, Markdown and CSV files must be UTF-8 encoded.'); }
    }
    return type;
}

function createLibraryRouter({ store, AtlasError, enforceUpload = () => {} }) {
    const router = express.Router();
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, parts: 3 } });
    const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 60, keyGenerator: req => req.account?._id || req.profile.ownerId,
        standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many document changes. Try again later.' } });
    router.use((req, res, next) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : limiter(req, res, next));
    const route = fn => (req, res, next) => Promise.resolve().then(() => {
        if (!req.account) throw new AtlasError(401, 'Sign in to keep documents in your library.');
        if (req.params.document !== undefined && !DOCUMENT_ID.test(req.params.document)) throw new AtlasError(404, 'Document not found.');
        return fn(req, res, req.profile.ownerId);
    }).catch(next);
    async function projectFor(owner, value) {
        if (value === undefined || value === '') return undefined;
        if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/.test(value) || !await store.getProject(owner, value)) throw new AtlasError(404, 'Project not found.');
        return value;
    }
    router.get('/', route(async (req, res, owner) => res.json({ documents: await store.listDocuments(owner, await projectFor(owner, req.query.projectId)) })));
    router.post('/', upload.single('file'), route(async (req, res, owner) => {
        if (!req.file) throw new AtlasError(400, 'Choose a file to add.');
        enforceUpload(req);
        checkUpload(req.file, AtlasError);
        const projectId = await projectFor(owner, req.body?.projectId);
        const parsed = await parseDocument(req.file, { AtlasError });
        const document = await store.saveDocument(owner, { ...parsed, bytes: req.file.size, ...(projectId ? { projectId } : {}) });
        if (!document) throw new AtlasError(409, 'Your library holds up to 25 documents. Delete one to add another.');
        res.status(201).json({ document });
    }));
    router.delete('/:document', route(async (req, res, owner) => {
        if (!await store.deleteDocument(owner, req.params.document)) throw new AtlasError(404, 'Document not found.');
        res.sendStatus(204);
    }));
    return router;
}

module.exports = { parseDocument, checkUpload, createLibraryRouter, documentType, documentId, DOCUMENT_ID, TYPES };
