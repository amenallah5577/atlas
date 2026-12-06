'use strict';
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const string = { type: 'string' }, integer = { type: 'integer' };
const array = items => ({ type: 'array', items });
const reference = object({ text: string, source: integer, passage: integer, quote: string });
const evidenceReference = object({ source: integer, passage: integer, quote: string });
const ROUTE_SCHEMA = object({ action: { type: 'string', enum: ['answer', 'research', 'jobs', 'marketplace', 'pdf', 'clarify'] }, answer: string,
    objective: string, queries: array(string) });
const PLAN_SCHEMA = object({ queries: array(string) });
function evidenceSchema(fields) {
    return { ...object({ answer: array(object({ text: string, cites: array(evidenceReference) })), followUps: array(string), missing: array(string),
        findings: array({ $ref: '#/$defs/reference' }), assessments: array(object({ text: string, conflict: { type: 'boolean' }, evidence: array(evidenceReference) })),
        listings: array(object({ source: integer, fields: fields?.length ? object(Object.fromEntries(fields.map(field => [field, { anyOf: [{ $ref: '#/$defs/reference' }, { type: 'null' }] }]))) : { type: 'null' } })) }), $defs: { reference } };
}
module.exports = { ROUTE_SCHEMA, PLAN_SCHEMA, evidenceSchema };
