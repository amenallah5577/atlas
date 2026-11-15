const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { parseArgs } = require('node:util');
const { cases, validateCases } = require('./atlas-v2-cases');
const { research, providerClients, LIMITS, FIELDS } = require('../atlas/research');
const { resolveConversation } = require('../atlas/intelligence-context');

const job = 'Senior React Developer at Northstar Labs. Full-time. Remote eligibility: France. Location: Paris. Salary: EUR 60000 per year. React experience required.';
const offer = 'Acme X2 256 GB. Seller: Northstar Store. Price: EUR 499. In stock. Delivery region: France. Shipping charges and taxes are not stated.';
const policy = 'The workshop is in Tunis. Travel reimbursement is limited to EUR 250. Original receipts are required. The deadline is 30 November 2026. The payment date is not specified.';
function pdf() {
  const pages = ['Workshop policy cover.', policy], objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [4 0 R 6 0 R] >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((text, i) => { const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`; objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`); });
  let out = '%PDF-1.4\n'; const offsets = objects.map((object, i) => { const offset = out.length; out += `${i + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const xref = out.length; out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${xref}\n%%EOF`;
  return { originalname: 'evaluation-policy.pdf', buffer: Buffer.from(out) };
}
function snapshot(testCase) {
  const text = ['jobs', 'followup'].includes(testCase.category) ? job : testCase.category === 'marketplace' ? offer :
    'This synthetic frozen bulletin does not establish the requested current fact. Current conditions, prices, versions and office holders must be verified from up-to-date primary sources.';
  return { title: 'Synthetic evaluation source', url: 'https://fixtures.example.org/' + testCase.category, raw_content: text, content: text,
    published_date: '2026-11-14' };
}
function history(testCase) {
  if (!testCase.prior) return [];
  const source = { url: 'https://fixtures.example.org/jobs', title: 'Northstar vacancy', checkedAt: '2026-11-14T00:00:00Z', passages: [{ text: job }] };
  return [{ id: 'original', role: 'user', text: 'Find senior React developer jobs in Paris.', filters: { role: 'React developer', location: 'Paris' } },
    { id: 'previous', role: 'assistant', replyTo: 'original', text: 'Supported vacancy details.', report: { kind: 'jobs', sources: [source], findings: [], listings: [] } }];
}
function fixtureCompletion(testCase, messages, options) {
  if (options.purpose === 'route') return JSON.stringify({ action: testCase.expectedKind === 'chat' ? 'answer' : testCase.expectedKind,
    answer: 'A concise fixture response used only to exercise application control flow.', objective: testCase.question, queries: [testCase.question] });
  if (options.purpose === 'plan') return JSON.stringify({ queries: [testCase.question, testCase.question + ' primary source', testCase.question + ' limitations'] });
  let payload; try { payload = JSON.parse(messages.at(-1).content); } catch { return 'Fixture response. Model quality is not measured in fixture mode.'; }
  if (!payload.evidence) return 'Fixture response. Model quality is not measured in fixture mode.';
  const passage = payload.evidence[0]?.passages[0]?.text;
  if (!passage) return JSON.stringify({ findings: [], assessments: [], listings: [] });
  const quote = passage.slice(0, 180), ref = text => ({ text, quote: passage.slice(0, 500), source: 1, passage: 1 });
  const fields = testCase.expectedKind === 'jobs' ? { title: ref('Senior React Developer'), employer: ref('Northstar Labs') } :
    testCase.expectedKind === 'marketplace' ? { 'product and variant': ref('Acme X2 256 GB'), seller: ref('Northstar Store'), 'price and currency': ref('EUR 499') } : null;
  return JSON.stringify({ findings: [{ text: quote, quote, source: 1, passage: 1 }], assessments: [], listings: fields ? [{ source: 1, fields: Object.fromEntries(FIELDS[testCase.expectedKind].map(key => [key, fields[key] || null])) }] : [] });
}
async function runCase(testCase, depth, liveClients) {
  const trace = { modelCalls: 0, searches: 0, stages: [] }, started = performance.now();
  const messages = history(testCase), file = testCase.category === 'pdf' ? pdf() : undefined;
  const request = { text: testCase.question, mode: 'auto', depth, filters: {}, clientId: randomUUID(), intelligenceV2: true, timezone: 'Africa/Tunis', conversationId: randomUUID() };
  const resolved = resolveConversation(request, messages, { hasFile: !!file });
  const clients = { intelligenceV2: true, ready() {}, async search() { trace.searches++; return [snapshot(testCase)]; },
    async extract() { return []; }, async complete(input, structured, signal, options = {}) {
      trace.modelCalls++;
      if (liveClients) return liveClients.complete(input, structured, signal, options);
      return { content: fixtureCompletion(testCase, input, options), tokens: 0, provider: 'fixture', model: 'scripted-control-flow' };
    } };
  let report, error;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), LIMITS[depth].ms);
  try { report = await research({ ...resolved, input: { ...resolved.input, intelligenceV2: true }, file, clients, history: messages,
    ownerId: 'evaluation:' + request.conversationId, memories: [], signal: controller.signal,
    authorize: async () => {}, stage: stage => trace.stages.push(stage), partial() {} }); }
  catch (failure) { error = { status: failure.status || 502, message: failure.name === 'AbortError' ? 'Evaluation time limit reached' : String(failure.message).slice(0, 200) }; }
  finally { clearTimeout(timer); }
  const claims = [...(report?.findings || []), ...(report?.listings || []).flatMap(item => Object.values(item.fields))].filter(Boolean);
  const exactSupport = claims.filter(claim => report.sources[claim.source - 1]?.passages[claim.passage - 1]?.text.includes(claim.quote) && claim.quote.includes(claim.text)).length;
  return { id: testCase.id, split: testCase.split, category: testCase.category, depth, latencyMs: Math.round(performance.now() - started),
    trace, error, report, checks: { routing: report?.kind === testCase.expectedKind, boundedCalls: trace.modelCalls <= (report?.kind === 'chat' ? 1 : LIMITS[depth].calls),
      boundedSearches: trace.searches <= LIMITS[depth].searches, ordinaryNoSearch: testCase.category !== 'general' || trace.searches === 0,
      exactEvidenceMatches: exactSupport, exactEvidenceClaims: claims.length }, manualReview: null };
}
async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, live: { type: 'boolean' }, limit: { type: 'string', default: '100' },
    depth: { type: 'string', default: 'quick' }, category: { type: 'string', default: 'all' }, split: { type: 'string', default: 'all' }, out: { type: 'string' }, resume: { type: 'boolean' }, annotations: { type: 'string' } } });
  const counts = validateCases(), limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !['quick', 'detailed'].includes(values.depth) || !['all', 'development', 'held-out'].includes(values.split)) throw new Error('Invalid evaluation options.');
  if (values.category !== 'all' && !Object.hasOwn(counts, values.category)) throw new Error('Unknown evaluation category.');
  const selected = cases.filter(c => (values.split === 'all' || c.split === values.split) && (values.category === 'all' || c.category === values.category)).slice(0, limit);
  const metadata = { createdAt: new Date().toISOString(), scope: 'Actual Atlas resolve/retrieve/PDF/validate pipeline with synthetic frozen search snapshots; browser rendering is checked separately.',
    mode: values.live ? 'live-model-frozen-retrieval' : 'fixture-control-flow-only', modelQualityMeasured: !!values.live, counts, heldOut: 30,
    depth: values.depth, caseCount: selected.length, datasetHash: createHash('sha256').update(JSON.stringify(cases)).digest('hex') };
  if (values['dry-run']) { console.log(JSON.stringify(metadata, null, 2)); return; }
  let liveClients;
  if (values.live) {
    require('dotenv').config({ quiet: true });
    const env = { ...process.env, ATLAS_INTELLIGENCE_V2: 'true' };
    if (env.ATLAS_LLM_PROVIDER !== 'groq' || env.ATLAS_FREE_PROVIDERS_CONFIRMED !== 'true') throw new Error('Live evaluation requires the confirmed Groq Free configuration.');
    liveClients = providerClients({ env, store: require('../atlas/store').createStore(env) });
  }
  const output = path.resolve(values.out || path.join(__dirname, 'runs', 'atlas-v2-' + new Date().toISOString().replace(/[:.]/g, '-')));
  fs.mkdirSync(output, { recursive: true }); const filename = path.join(output, 'responses.jsonl');
  if (fs.existsSync(filename) && !values.resume) throw new Error('Existing evaluation output: use --resume or a new directory.');
  const rows = fs.existsSync(filename) ? fs.readFileSync(filename, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  fs.writeFileSync(path.join(output, 'metadata.json'), JSON.stringify(metadata, null, 2));
  for (const c of selected) {
    if (rows.some(row => row.id === c.id)) continue;
    const row = await runCase(c, values.depth, liveClients); rows.push(row); fs.appendFileSync(filename, JSON.stringify(row) + '\n');
    console.log(`${c.id}: ${row.error ? row.error.status : row.checks.routing ? 'completed' : 'routing mismatch'} (${row.latencyMs} ms)`);
    if (row.error && [401, 403, 429, 503].includes(row.error.status)) break;
  }
  const annotations = values.annotations ? JSON.parse(fs.readFileSync(values.annotations, 'utf8')) : [];
  const reviewed = rows.map(row => annotations.find(item => item.id === row.id)).filter(Boolean);
  for (const item of reviewed) for (const key of ['criticalCorrect', 'criticalTotal', 'supportedCitations', 'citationTotal', 'requiredCovered', 'requiredTotal']) {
    if (!Number.isInteger(item[key]) || item[key] < 0) throw new Error('Invalid manual annotation.');
  }
  for (const item of reviewed) if (item.criticalCorrect > item.criticalTotal || item.supportedCitations > item.citationTotal || item.requiredCovered > item.requiredTotal) throw new Error('Annotation numerator exceeds its denominator.');
  const metric = (numerator, denominator) => { const sum = reviewed.reduce((n, row) => n + row[denominator], 0); return sum ? reviewed.reduce((n, row) => n + row[numerator], 0) / sum : null; };
  const quality = { criticalFieldAccuracy: metric('criticalCorrect', 'criticalTotal'), citationSupport: metric('supportedCitations', 'citationTotal'), requiredAnswerCoverage: metric('requiredCovered', 'requiredTotal') };
  const summary = { ...metadata, attempted: rows.length, errors: rows.filter(row => row.error).length, complete: selected.every(c => rows.some(row => row.id === c.id)),
    routingPasses: rows.filter(row => row.checks.routing).length, budgetPasses: rows.filter(row => row.checks.boundedCalls && row.checks.boundedSearches).length,
    manualReviewed: reviewed.length, quality,
    releaseReady: !!values.live && selected.length >= 30 && new Set(selected.map(c => c.category)).size === 6 && selected.every(c => reviewed.some(row => row.id === c.id)) && rows.every(row => !row.error && row.checks.routing && row.checks.boundedCalls && row.checks.boundedSearches) &&
      quality.criticalFieldAccuracy >= .95 && quality.citationSupport >= .9 && quality.requiredAnswerCoverage >= .9 };
  fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(output, 'report.md'), `# Atlas pipeline evaluation\n\nMode: ${metadata.mode}.\n\nAttempted ${rows.length}/${selected.length}; routing ${summary.routingPasses}/${rows.length}; budget checks ${summary.budgetPasses}/${rows.length}.\n\nManual annotations: ${reviewed.length}. Release quality gate: ${summary.releaseReady ? 'passed' : 'not established'}.\n\nFixture outputs measure engineering behavior only. Exact quote matching is not semantic citation support. Live-model runs use frozen synthetic retrieval, not current real-web facts. Browser rendering and account persistence have separate integration/UI checks.\n`);
  console.log(JSON.stringify({ output, ...summary }));
  if (!summary.complete || summary.errors || summary.routingPasses !== rows.length || summary.budgetPasses !== rows.length) process.exitCode = 1;
}
module.exports = { runCase, pdf };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
