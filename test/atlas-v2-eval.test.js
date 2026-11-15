const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cases, validateCases } = require('../eval/atlas-v2-cases');
const { runCase } = require('../eval/atlas-v2-run');

test('Atlas evaluation has 100 English cases with a stratified 30-case held-out set', () => {
  assert.deepEqual(validateCases(), { general: 20, current: 20, followup: 20, pdf: 20, jobs: 10, marketplace: 10 });
  for (const category of new Set(cases.map(c => c.category))) {
    const group = cases.filter(c => c.category === category);
    assert.equal(group.filter(c => c.split === 'held-out').length / group.length, .3);
  }
});
test('Atlas pipeline evaluation exercises ordinary chat, fresh research, follow-ups, actual PDF parsing and listings', async () => {
  for (const category of ['general', 'current', 'followup', 'pdf', 'jobs', 'marketplace']) {
    const row = await runCase(cases.find(c => c.category === category), 'quick');
    assert.equal(row.error, undefined, category);
    assert.equal(row.checks.routing, true, category);
    assert.equal(row.checks.boundedCalls, true);
    assert.equal(row.checks.boundedSearches, true);
    assert.equal(row.manualReview, null);
    if (category === 'general') assert.equal(row.trace.searches, 0);
    if (category === 'pdf') assert(row.report.sources.some(source => source.passages.some(passage => passage.page === 2)));
  }
});
test('Atlas evaluation records provider quota failures without an automatic model retry', async () => {
  let calls = 0;
  const result = await runCase(cases.find(c => c.category === 'current'), 'quick', { async complete() {
    calls++; throw Object.assign(new Error('Free allowance exhausted'), { status: 429 });
  } });
  assert.equal(calls, 1); assert.equal(result.error.status, 429); assert.equal(result.checks.routing, false);
});
