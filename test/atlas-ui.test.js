const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDepthPreference, renderMarkdown } = require('../public/atlas-ui');

test('a selected Quick or Detailed mode survives resets, late account defaults, and page reloads', () => {
    const storage = new Map(), shown = [];
    const options = { read: key => storage.get(key), write: (key, value) => storage.set(key, value), onChange: value => shown.push(value) };
    const depth = createDepthPreference(options);
    depth.identity('member', 'detailed');
    depth.choose('quick');
    depth.default('detailed'); // account refresh or a theme preference response
    assert.equal(depth.value, 'quick');
    const reload = createDepthPreference(options); reload.identity('member', 'detailed');
    assert.equal(reload.value, 'quick');
    reload.choose('detailed'); reload.default('quick');
    assert.equal(reload.value, 'detailed');
    assert.equal(shown.at(-1), 'detailed');
});

test('mode preferences are isolated between accounts and a failed draft cannot overwrite a newer choice', () => {
    const storage = new Map();
    const depth = createDepthPreference({ read: key => storage.get(key), write: (key, value) => storage.set(key, value), onChange: () => {} });
    depth.identity('first'); depth.choose('detailed');
    const submittedRevision = depth.revision;
    depth.choose('quick'); depth.restore('detailed', submittedRevision);
    assert.equal(depth.value, 'quick');
    depth.identity('second'); assert.equal(depth.value, 'quick');
    depth.choose('detailed'); depth.identity('first'); assert.equal(depth.value, 'quick');
    depth.identity(null); assert.equal(depth.value, 'quick');
    depth.choose('invalid'); assert.equal(depth.value, 'quick');
});

test('mode selection remains usable when browser storage is unavailable', () => {
    const depth = createDepthPreference({ read: () => { throw Error(); }, write: () => { throw Error(); }, onChange: () => {} });
    depth.identity('member', 'quick'); depth.choose('detailed'); depth.default('quick');
    assert.equal(depth.value, 'detailed');
});

test('explicitly choosing the already-selected Quick option wins over a late Detailed default', () => {
    const storage = new Map();
    const depth = createDepthPreference({ read: key => storage.get(key), write: (key, value) => storage.set(key, value), onChange: () => {} });
    depth.identity('member', 'quick'); depth.choose('quick');
    const selectedRevision = depth.revision;
    depth.choose('quick'); depth.default('detailed');
    assert.equal(depth.value, 'quick');
    assert.equal(depth.revision, selectedRevision);
    assert.equal(storage.get('atlas-depth:member'), 'quick');
});

function fixtureDocument() {
    class Node {
        constructor(tag, text = '') { this.tagName = tag; this.children = []; this.value = text; this.listeners = {}; this.attributes = {}; }
        append(...items) { for (const item of items) { if (item.tagName === '#fragment') this.children.push(...item.children); else this.children.push(item); } }
        set textContent(value) { this.value = String(value); this.children = []; }
        get textContent() { return this.value + this.children.map(item => item.textContent).join(''); }
        setAttribute(key, value) { this.attributes[key] = value; }
        addEventListener(key, value) { this.listeners[key] = value; }
    }
    let copied;
    return { createElement: tag => new Node(tag), createTextNode: value => new Node('#text', value), createDocumentFragment: () => new Node('#fragment'),
        defaultView: { navigator: { clipboard: { async writeText(value) { copied = value; } } } }, get copied() { return copied; } };
}
const all = node => [node, ...node.children.flatMap(all)];

test('answer Markdown produces lists, tables, inline formatting, and copyable fenced code', async () => {
    const doc = fixtureDocument();
    const result = renderMarkdown('## Answer\n\n- **One**\n- Two with `code`\n\n| Name | Value |\n| --- | --- |\n| A | 2 |\n\n```js\nconst value = "<safe>";\n```', doc);
    const nodes = all(result), tags = nodes.map(node => node.tagName);
    for (const tag of ['h3', 'ul', 'li', 'strong', 'code', 'table', 'th', 'td', 'pre', 'button']) assert.ok(tags.includes(tag), tag);
    const copy = nodes.find(node => node.tagName === 'button');
    await copy.listeners.click();
    assert.equal(doc.copied, 'const value = "<safe>";');
    assert.equal(copy.textContent, 'Copied');
});

test('model HTML and unsafe Markdown links remain inert text', () => {
    const doc = fixtureDocument();
    const result = renderMarkdown('<img src=x onerror=alert(1)>\n<script>alert(1)</script>\n\n[bad](javascript:alert(1)) [bad](data:text/html,evil) [safe](https://example.com/docs)', doc);
    const nodes = all(result), links = nodes.filter(node => node.tagName === 'a');
    assert.equal(nodes.some(node => ['img', 'script', 'iframe', 'style'].includes(node.tagName)), false);
    assert.match(result.textContent, /onerror=alert/);
    assert.equal(links.length, 1);
    assert.equal(links[0].href, 'https://example.com/docs');
    assert.equal(links[0].rel, 'noopener noreferrer');
});
