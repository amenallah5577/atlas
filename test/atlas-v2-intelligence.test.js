const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { intent, checkOutput, research, providerClients, sourceRank } = require('../atlas/research');
const { resolveConversation, validatedTimezone } = require('../atlas/intelligence-context');
const { calculate, convert, simpleCalculation, offerTotals } = require('../atlas/calculation');
const { rememberDocument, documentPages, releaseDocumentContext, TTL } = require('../atlas/document-index');
const { evidenceSchema } = require('../atlas/intelligence-schemas');
const signal = () => new AbortController().signal;
const ref = (text, quote, source = 1) => ({ text, quote, source, passage: 1 });
const input = (text, depth = 'quick') => ({ text, depth, mode: 'auto', filters: {}, intelligenceV2: true });
const run = options => research({ input: input('Research the battery test'), kind: 'research', context: [], signal: signal(), stage() {}, partial() {}, ...options });
const quote = 'The tested battery lasts 14 hours under the documented test conditions.';
const answer = () => JSON.stringify({ findings: [ref('14 hours', quote)], listings: [], assessments: [] });

test('current financial and weather questions search while educational writing stays direct', () => {
    for (const text of ['Will it rain in Tunis tomorrow?', 'What is the price of Bitcoin?', "Look up today's gold price.", 'What is the EUR USD exchange rate?', 'Current stock prices']) assert.equal(intent(text, 'auto', false), 'research', text);
    for (const text of ['Explain how weather forecasts work', 'Write about Bitcoin prices', 'Define a stock']) assert.equal(intent(text, 'auto', false), 'chat', text);
    assert.equal(intent('Buy a gold coin under 100 EUR', 'auto', false), 'marketplace');
});

test('task resolution retains earlier constraints and locates a PDF before intervening web research', () => {
    const history = [{ id: 'q1', role: 'user', text: 'Find senior React developer jobs in Paris', filters: { role: 'React developer', experience: 'Senior', location: 'Paris' } },
        { role: 'assistant', replyTo: 'q1', report: { kind: 'jobs', sources: [{ url: 'https://careers.example.org/job', title: 'React developer' }], findings: [], listings: [] } }];
    const resolved = resolveConversation(input('Find more like those but remote'), history, {});
    assert.equal(resolved.kind, 'jobs');
    assert.match(resolved.input.resolvedText, /React developer jobs in Paris/);
    assert.equal(resolved.input.filters['work style'], 'Remote');
    assert.equal(resolved.input.filters.experience, 'Senior');
    const changed = resolveConversation(input('Find more like those in Berlin instead'), history, {});
    assert.equal(changed.input.filters.location, 'Berlin'); assert.doesNotMatch(changed.input.resolvedText, /Paris/);
    history.push({ id: 'q2', role: 'user', text: 'Summarize benefits.pdf' }, { role: 'assistant', replyTo: 'q2', report: { kind: 'pdf', sources: [{ url: '', title: 'benefits.pdf', passages: [{ page: 1, text: 'Saved document content.' }] }] } },
        { id: 'q3', role: 'user', text: 'Research current weather' }, { role: 'assistant', replyTo: 'q3', report: { kind: 'research', sources: [{ url: 'https://weather.example.org', title: 'Weather' }] } });
    const pdf = resolveConversation(input('What does page two of that PDF say?'), history, {});
    assert.equal(pdf.kind, 'pdf'); assert.equal(pdf.prior.sources[0].title, 'benefits.pdf');
});

test('critical offer fields cannot cross sources or nearby product variants', () => {
    const first = 'Acme X2 256 GB is sold by Store A for USD 900.';
    const second = 'Other Phone 128 GB is sold by Store B for USD 100.';
    const sources = [{ url: 'https://a.example.org/offer', passages: [{ text: first }] }, { url: 'https://b.example.org/offer', passages: [{ text: second }] }];
    const fields = { 'product and variant': ref('Acme X2 256 GB', first), seller: ref('Store A', first), 'price and currency': ref('USD 100', second, 2) };
    const output = checkOutput(JSON.stringify({ listings: [{ source: 1, fields }] }), sources, 'marketplace');
    assert.equal(output.listings.length, 1); assert.equal(output.listings[0].fields['price and currency'], undefined);
    sources[0].passages.push({ text: second }); fields['price and currency'] = { ...ref('USD 100', second), passage: 2 };
    assert.equal(checkOutput(JSON.stringify({ listings: [{ source: 1, fields }] }), sources, 'marketplace').listings[0].fields['price and currency'], undefined);
});

test('quote presence alone cannot validate unsupported shipping, eligibility or negation claims', () => {
    const text = 'Acme X2 is sold by Store A for USD 900. Shipping is not available worldwide.';
    const sources = [{ url: 'https://a.example.org/offer', passages: [{ text }] }];
    for (const claim of ['Shipping is free worldwide.', 'Shipping is available worldwide.', 'Everyone is eligible for remote work.']) {
        const output = checkOutput(JSON.stringify({ assessments: [{ text: claim, evidence: [{ source: 1, passage: 1, quote: text }] }] }), sources, 'research');
        assert.equal(output.assessments.length, 0, claim);
    }
    assert.throws(() => checkOutput('null', sources, 'research'), { status: 502 });
});

test('safe arithmetic and unit conversion never execute code or invent unknown offer fees', () => {
    assert.equal(calculate('(12 + 3) * 4 / 2'), 30); assert.equal(calculate('12.5% * 80'), 10);
    assert.equal(convert(2, 'km', 'm'), 2000); assert.equal(convert(32, 'f', 'c'), 0);
    assert.match(simpleCalculation('What is 25% of 80?').text, /= 20/);
    for (const text of ['process.exit()', 'Math.random()', '1/0', '1..2', '1.. +2', '1 2', '('.repeat(21) + '1' + ')'.repeat(21)]) assert.throws(() => calculate(text));
    const listing = fees => [{ source: 1, fields: { 'price and currency': { source: 1, text: 'EUR 499' }, 'shipping and taxes': { source: 1, text: fees } } }];
    assert.equal(offerTotals(listing('Shipping EUR 10; taxes included'))[0].value, 509);
    for (const fees of ['Shipping unknown; taxes included', 'Free shipping; taxes unknown', 'Shipping USD 10; taxes included']) assert.deepEqual(offerTotals(listing(fees)), []);
});

test('document index is owner/conversation scoped, expires after inactivity and supports explicit closure', () => {
    const owner = randomUUID(), conversation = randomUUID(), now = Date.now(), file = { buffer: Buffer.from('private document') };
    const id = rememberDocument(owner, conversation, file, [{ num: 7, text: 'Previously unseen page seven.' }], now);
    assert.equal(documentPages(owner, conversation, id, now + 1)[0].num, 7);
    assert.equal(documentPages('another-owner', conversation, id, now + 2), null);
    assert.equal(documentPages(owner, 'another-chat', id, now + 2), null);
    assert.equal(documentPages(owner, conversation, id, now + TTL + 2), null);
    rememberDocument(owner, conversation, file, [{ num: 7, text: 'Content.' }], now + TTL + 3);
    releaseDocumentContext(owner, conversation); assert.equal(documentPages(owner, conversation, id), null);
});

test('PDF follow-up retrieves an unseen page from the index and asks for reupload once expired', async () => {
    const ownerId = randomUUID(), conversationId = randomUUID(), file = { buffer: Buffer.from('indexed pdf') };
    const documentId = rememberDocument(ownerId, conversationId, file, [{ num: 1, text: 'This is the cover page for our benefits documentation.' }, { num: 7, text: 'The documented reimbursement deadline is 30 November 2026.' }]);
    const prior = { kind: 'pdf', sources: [{ documentId, title: 'benefits.pdf', url: '', passages: [{ page: 1, text: 'This is the saved cover page for our benefits documentation.' }] }] };
    const clients = { async complete(messages) { const passage = JSON.parse(messages.at(-1).content).evidence[0].passages[0]; return { content: JSON.stringify({ findings: [ref(passage.text, passage.text)], listings: [], assessments: [] }) }; } };
    const report = await run({ input: input('What is the deadline on page 7?'), kind: 'pdf', prior, ownerId, conversationId, clients });
    assert.equal(report.sources[0].passages[0].page, 7); assert.equal(report.schemaVersion, 2);
    assert.ok(report.findings[0].evidenceId);
    releaseDocumentContext(ownerId, conversationId);
    const expired = await run({ input: input('What is the deadline on page 7?'), kind: 'pdf', prior, ownerId, conversationId, clients });
    assert.match(expired.text, /Attach the PDF again/); assert.equal(expired.usage.calls, 0);
});

test('semantic routing answers ordinary chat in one call with approved memories kept as user context', async () => {
    const calls = [];
    const clients = { async complete(messages, structured, sig, options) { calls.push({ messages, structured, options }); return { content: JSON.stringify({ action: 'answer', answer: 'A closure retains its lexical scope.', objective: 'Explain closures', queries: [] }) }; } };
    const report = await run({ input: { ...input('Explain closures'), timezone: 'Africa/Tunis' }, kind: 'chat', clients, memories: [{ text: 'I am a JavaScript beginner.' }] });
    assert.equal(report.usage.calls, 1); assert.equal(report.kind, 'chat'); assert.equal(calls[0].options.purpose, 'route'); assert.ok(calls[0].options.schema);
    assert.match(calls[0].messages.find(message => message.content.includes('Approved account memories')).role, /user/);
    assert.equal(JSON.parse(calls[0].messages.at(-1).content).timezone, 'Africa/Tunis');
    assert.equal(validatedTimezone('bad/timezone'), 'UTC');
});

test('semantic routing, synthesis and review share the Quick/Detailed budgets and enforce account controls first', async () => {
    for (const depth of ['quick', 'detailed']) {
        const calls = [], searches = [], authorized = [];
        const clients = { ready() {}, async search(query, cap) { searches.push(query); assert.ok(authorized.includes('research')); return Array.from({ length: cap }, (_, i) => ({ title: 'Battery test', url: `https://test.example.org/${searches.length}/${i}`, raw_content: quote })); },
            async complete(messages, structured, sig, options) { calls.push(options.purpose); return { content: options.purpose === 'route' ? JSON.stringify({ action: 'research', objective: 'Research documented battery test', answer: '', queries: ['battery test', 'battery methodology', 'battery limitations'] }) : answer() }; } };
        const report = await run({ input: input('Does the new battery last all day?', depth), kind: 'chat', clients, authorize: async kind => authorized.push(kind) });
        assert.deepEqual(calls, depth === 'quick' ? ['route', 'answer'] : ['route', 'answer', 'review']);
        assert.equal(report.usage.calls, depth === 'quick' ? 2 : 3); assert.equal(searches.length, depth === 'quick' ? 1 : 3);
    }
    let searches = 0;
    await assert.rejects(run({ input: input('Does it rain?'), kind: 'chat', authorize: async () => { throw new Error('Web disabled'); }, clients: { async complete() { return { content: JSON.stringify({ action: 'research', objective: 'Weather', answer: '', queries: [] }) }; }, async search() { searches++; } } }), /Web disabled/);
    assert.equal(searches, 0);
});

test('Groq research sends a strict schema and reserves schema token overhead without enabling tools or streaming', async () => {
    let body; const reservations = [];
    const clients = providerClients({ env: { ATLAS_FREE_PROVIDERS_CONFIRMED: 'true', ATLAS_GROQ_API_KEY: 'fixture', ATLAS_INTELLIGENCE_V2: 'true' }, store: { async reserve(...args) { reservations.push(args); } },
        request: async (url, options) => { body = JSON.parse(options.body); return { ok: true, json: async () => ({ choices: [{ message: { content: answer() } }] }) }; } });
    const schema = evidenceSchema(['title', 'employer']);
    await clients.complete([{ role: 'user', content: 'Inspect this evidence.' }], true, signal(), { schema, purpose: 'answer', depth: 'detailed' });
    assert.equal(body.response_format.type, 'json_schema'); assert.equal(body.response_format.json_schema.strict, true);
    assert.equal(body.tools, undefined); assert.equal(body.stream, undefined);
    assert.ok(reservations.find(([name]) => name.endsWith('-tokens'))[2] > body.max_completion_tokens + 100);
});

test('non-listing strict schemas avoid empty object properties rejected by Groq', () => {
    for (const fields of [undefined, []]) {
        const schema = evidenceSchema(fields);
        assert.deepEqual(schema.properties.listings.items.properties.fields, { type: 'null' });
        const visit = node => { if (!node || typeof node !== 'object') return; if (node.type === 'object') { assert.ok(Object.keys(node.properties).length); assert.deepEqual(node.required, Object.keys(node.properties)); assert.equal(node.additionalProperties, false); } Object.values(node).forEach(visit); };
        visit(schema);
    }
});

test('source ranking combines relevance, primary-source signals, readable content and dated freshness', () => {
    const primary = { title: 'Node.js timeout API', url: 'https://nodejs.org/docs/api', raw_content: 'Node.js timeout API behavior', published_date: new Date().toISOString() };
    const unrelated = { title: 'Directory', url: 'https://directory.example.org', content: 'Unrelated navigation' };
    assert.ok(sourceRank(primary, 'current Node.js timeout API') > sourceRank(unrelated, 'current Node.js timeout API'));
});
