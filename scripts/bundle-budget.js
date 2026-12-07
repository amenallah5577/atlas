#!/usr/bin/env node
// Fails when the JavaScript the browser loads up front (the entry script and its preloaded chunks) is over budget.
// Lazy chunks, such as Settings and the sign-in dialog, are not counted.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BUDGET_KB = 150;
const webDir = path.resolve(__dirname, '..', 'dist', 'web');
const indexFile = path.join(webDir, 'index.html');
if (!fs.existsSync(indexFile)) {
    console.error('No build found at dist/web. Run `npm run build` first.');
    process.exit(1);
}
const html = fs.readFileSync(indexFile, 'utf8');
const files = new Set();
for (const match of html.matchAll(/<script[^>]+src="([^"]+\.js)"|<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)) files.add(match[1] || match[2]);
let total = 0;
for (const url of files) {
    const file = path.join(webDir, url.replace(/^\/app\//, '').replace(/^\//, ''));
    const size = zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
    total += size;
    console.log(url + '  ' + (size / 1024).toFixed(1) + ' KB gzip');
}
const kb = total / 1024;
console.log('Initial JavaScript: ' + kb.toFixed(1) + ' KB gzip (budget ' + BUDGET_KB + ' KB)');
if (!files.size) { console.error('No entry script found in dist/web/index.html.'); process.exit(1); }
if (kb > BUDGET_KB) { console.error('Over budget by ' + (kb - BUDGET_KB).toFixed(1) + ' KB.'); process.exit(1); }
