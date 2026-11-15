'use strict';

// Shared UI helpers deliberately create DOM nodes instead of accepting model HTML.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.AtlasUI = api;
})(typeof window === 'object' ? window : {}, function () {
    const validDepth = value => value === 'quick' || value === 'detailed';
    function createDepthPreference({ read, write, onChange }) {
        let identity = 'guest', value = 'quick', chosen = false, revision = 0;
        const key = () => 'atlas-depth:' + identity;
        const emit = () => onChange(value);
        return {
            get value() { return value; }, get revision() { return revision; },
            identity(id, fallback = 'quick') {
                identity = id || 'guest'; revision++;
                let saved; try { saved = read(key()); } catch { /* Storage may be unavailable. */ }
                chosen = validDepth(saved); value = chosen ? saved : validDepth(fallback) ? fallback : 'quick'; emit();
            },
            choose(next) {
                if (!validDepth(next)) return;
                if (chosen && value === next) { emit(); return; }
                value = next; chosen = true; revision++;
                try { write(key(), value); } catch { /* Keep the selection for this tab. */ }
                emit();
            },
            default(next) { if (!chosen && validDepth(next)) { value = next; emit(); } },
            restore(next, expectedRevision) {
                if (expectedRevision === revision && validDepth(next)) { value = next; emit(); }
            }
        };
    }
    function renderMarkdown(text, doc = document) {
        const fragment = doc.createDocumentFragment();
        const node = (tag, value) => { const el = doc.createElement(tag); if (value !== undefined) el.textContent = value; return el; };
        const safeLink = value => {
            if (/^#[\w-]+$/.test(value)) return value;
            try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
        };
        function inline(parent, value, depth = 0) {
            if (depth > 4) { parent.append(doc.createTextNode(value)); return; }
            const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^\[\]\n]+\]\([^\s)]+\))/g;
            let start = 0;
            for (const match of value.matchAll(pattern)) {
                parent.append(doc.createTextNode(value.slice(start, match.index)));
                const token = match[0];
                if (token.startsWith('`')) parent.append(node('code', token.slice(1, -1)));
                else if (token.startsWith('[')) {
                    const link = token.match(/^\[([^\]]+)\]\((.+)\)$/), href = safeLink(link[2]);
                    if (href) { const anchor = node('a'); anchor.href = href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; inline(anchor, link[1], depth + 1); parent.append(anchor); }
                    else parent.append(doc.createTextNode(token));
                } else {
                    const strong = token.startsWith('**') || token.startsWith('__'), el = node(strong ? 'strong' : 'em');
                    inline(el, token.slice(strong ? 2 : 1, strong ? -2 : -1), depth + 1); parent.append(el);
                }
                start = match.index + token.length;
            }
            parent.append(doc.createTextNode(value.slice(start)));
        }
        const lines = String(text || '').slice(0, 80_000).replace(/\r\n?/g, '\n').split('\n');
        const cells = line => line.trim().replace(/^\||\|$/g, '').split('|').map(value => value.trim());
        const tableRule = line => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line || '');
        let i = 0;
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) { i++; continue; }
            const fence = line.match(/^\s*```([\w+-]*)\s*$/);
            if (fence) {
                i++; const code = [];
                while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
                if (i < lines.length) i++;
                const block = node('div'), header = node('div'), pre = node('pre'), source = node('code', code.join('\n'));
                block.className = 'code-block'; header.className = 'code-heading';
                header.append(node('span', fence[1] || 'Code'));
                const copy = node('button', 'Copy code'); copy.type = 'button'; copy.className = 'quiet copy-code';
                copy.addEventListener('click', async () => {
                    try { await doc.defaultView.navigator.clipboard.writeText(source.textContent); copy.textContent = 'Copied'; }
                    catch { copy.textContent = 'Select code to copy'; }
                });
                header.append(copy); pre.append(source); block.append(header, pre); fragment.append(block); continue;
            }
            if (i + 1 < lines.length && line.includes('|') && tableRule(lines[i + 1])) {
                const wrap = node('div'), table = node('table'), head = node('thead'), heading = node('tr'), body = node('tbody');
                wrap.className = 'markdown-table'; wrap.tabIndex = 0; wrap.setAttribute('aria-label', 'Scrollable answer table');
                const labels = cells(line); for (const label of labels) { const cell = node('th'); cell.scope = 'col'; inline(cell, label); heading.append(cell); }
                head.append(heading); i += 2;
                while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
                    const row = node('tr'), values = cells(lines[i++]);
                    for (let index = 0; index < labels.length; index++) { const cell = node('td'); inline(cell, values[index] || ''); row.append(cell); }
                    body.append(row);
                }
                table.append(head, body); wrap.append(table); fragment.append(wrap); continue;
            }
            const heading = line.match(/^(#{1,6})\s+(.+)$/);
            if (heading) { const el = node('h' + Math.min(heading[1].length + 1, 6)); inline(el, heading[2]); fragment.append(el); i++; continue; }
            const list = line.match(/^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/);
            if (list) {
                const ordered = Boolean(list[2]), el = node(ordered ? 'ol' : 'ul');
                while (i < lines.length) {
                    const item = lines[i].match(/^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/);
                    if (!item || Boolean(item[2]) !== ordered) break;
                    const li = node('li'); inline(li, item[3]); el.append(li); i++;
                }
                fragment.append(el); continue;
            }
            if (/^>\s?/.test(line)) { const el = node('blockquote'); inline(el, line.replace(/^>\s?/, '')); fragment.append(el); i++; continue; }
            const paragraph = node('p'); inline(paragraph, line); i++;
            while (i < lines.length && lines[i].trim() && !/^(?:#{1,6}\s|\s*```|\s*[-+*]\s|\s*\d+\.\s|>)/.test(lines[i]) && !tableRule(lines[i + 1])) {
                paragraph.append(node('br')); inline(paragraph, lines[i++]);
            }
            fragment.append(paragraph);
        }
        return fragment;
    }
    return { createDepthPreference, renderMarkdown };
});
