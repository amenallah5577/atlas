'use strict';
const { createHash } = require('node:crypto');
const stop = new Set(('the a an and or for to of in on at by with from is are was were be been it its this that these those as can could may might should would will role offer product job candidate suit suitable fits fit recommended recommendation recommend appears suggests based evidence source sources documented information not no only but than also you your has have had use using requires requirement requirements experience').split(' '));
const tokens = value => String(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const stem = word => word.replace(/(?:ing|ed|es|s)$/, '');
function supportsAssessment(text, evidence) {
    const quote = evidence.map(reference => reference.quote).join(' ').toLowerCase();
    const vocabulary = new Set(tokens(quote).map(stem));
    const content = tokens(text).filter(word => word.length > 2 && !stop.has(word));
    // Refuse new predicates/eligibility/geographies, even if the citation itself exists.
    if (!content.length || content.some(word => !vocabulary.has(stem(word)))) return false;
    for (const [claim, support] of [[/\b(?:free|no cost)\b/i, /\b(?:free|no cost|no charge)\b/i],
        [/\b(?:worldwide|anywhere|everyone|guaranteed|unlimited)\b/i, /\b(?:worldwide|anywhere|everyone|guaranteed|unlimited)\b/i]]) {
        if (claim.test(text) && !support.test(quote)) return false;
    }
    const negative = value => /\b(?:not|never|cannot|can't|no|out of stock|sold out|unavailable|ineligible|excluded)\b/i.test(value);
    if (negative(text) !== negative(quote) && /\b(?:available|eligible|remote|included|free|stock|accept|deliver|ship)\b/i.test(text)) return false;
    return true;
}
function sameEntity(field, title, source) {
    if (field.source !== title.source) return false;
    const entity = tokens(title.text).filter(word => !stop.has(word));
    const quote = field.quote.toLowerCase();
    const identifiers = entity.filter(word => /\d/.test(word));
    // Exact model/variant identifiers are consequential; never borrow a nearby variant.
    if (identifiers.length && !identifiers.every(word => tokens(quote).includes(word))) return false;
    const important = entity.filter(word => word.length > 2);
    return important.length ? important.every(word => tokens(quote).includes(word)) : quote.includes(title.text.toLowerCase());
}
function versionReport(report) {
    const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 24);
    const sources = report.sources.map(source => ({ ...source, id: source.id || digest((source.url || source.documentId || source.title) + ':' + (source.checkedAt || '')),
        passages: source.passages.map(passage => ({ ...passage, id: passage.id || digest((source.url || source.documentId || source.title) + ':' + (passage.page || '') + ':' + passage.text) })) }));
    const reference = item => ({ ...item, evidenceId: sources[item.source - 1]?.passages[item.passage - 1]?.id, support: 'supported' });
    const findings = report.findings.map(reference);
    const assessments = (report.assessments || []).map(item => ({ ...item, support: item.conflict ? 'conflicting' : 'supported', evidence: item.evidence.map(reference) }));
    const listings = report.listings.map(item => ({ ...item, id: digest((sources[item.source - 1]?.id || '') + ':' + Object.values(item.fields)[0]?.text),
        fields: Object.fromEntries(Object.entries(item.fields).map(([name, field]) => [name, reference(field)])) }));
    const answer = (report.answer || []).map(item => ({ ...item, support: 'supported', evidence: item.evidence.map(reference) }));
    return { ...report, schemaVersion: 2, sources, answer, findings, assessments, listings,
        claims: [...answer.map(item => ({ id: digest('answer:' + item.text), text: item.text, evidenceIds: item.evidence.map(ref => ref.evidenceId), support: item.support })),
            ...findings.map(item => ({ id: digest(item.text + item.evidenceId), text: item.text, evidenceIds: [item.evidenceId], support: item.support })),
            ...assessments.map(item => ({ id: digest(item.text), text: item.text, evidenceIds: item.evidence.map(ref => ref.evidenceId), support: item.support })),
            ...listings.flatMap(listing => Object.entries(listing.fields).map(([field, item]) => ({ id: digest(listing.id + ':' + field), text: item.text, field, listingId: listing.id, evidenceIds: [item.evidenceId], support: 'supported' })))] };
}
module.exports = { supportsAssessment, sameEntity, versionReport };
