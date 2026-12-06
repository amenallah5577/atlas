'use strict';
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { AtlasError } = require('./research');
const { instructionPattern } = require('./memory');

const ID = /^[0-9a-f-]{36}$/;
// Instructions may describe a job or a CV, so only credentials and payment numbers are refused, unlike saved memories.
const credentials = /(?:password|passcode|api[ _-]?key|secret key|access[ _-]?token|credit card|social security|bank account)|\b(?:sk-|gsk_|ghp_|xkeysib-)[A-Za-z0-9]|\b(?:\d[ -]?){13,19}\b/i;

function projectFields(body, partial = false) {
    const keys = Object.keys(body || {});
    if (!keys.length || keys.some(key => !['name', 'instructions'].includes(key))) throw new AtlasError(400, 'Send a project name and instructions.');
    const result = {};
    if (!partial || body.name !== undefined) {
        const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
        if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) throw new AtlasError(400, 'Name the project in up to 80 characters.');
        result.name = name;
    }
    if (!partial || body.instructions !== undefined) {
        const text = typeof body.instructions === 'string' ? body.instructions.replace(/\r\n?/g, '\n').trim() : '';
        if (body.instructions !== undefined && typeof body.instructions !== 'string') throw new AtlasError(400, 'Project instructions must be text.');
        if (text.length > 1500 || /[\x00-\x08\x0b-\x1f\x7f]/.test(text)) throw new AtlasError(400, 'Keep project instructions under 1,500 characters.');
        if (credentials.test(text) || instructionPattern.test(text)) {
            throw new AtlasError(400, 'Project instructions cannot include credentials, payment numbers or attempts to override Atlas rules.');
        }
        result.instructions = text;
    }
    return result;
}

function createProjectRouter({ store }) {
    const router = express.Router();
    router.use(express.json({ limit: '8kb' }));
    const limiter = rateLimit({ windowMs: 15 * 60_000, limit: 100, keyGenerator: req => req.account?._id || req.profile.ownerId,
        standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many project changes. Try again later.' } });
    router.use((req, res, next) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : limiter(req, res, next));
    const route = fn => (req, res, next) => Promise.resolve().then(() => {
        if (!req.account) throw new AtlasError(401, 'Sign in to use projects.');
        if (req.params.project !== undefined && !ID.test(req.params.project)) throw new AtlasError(404, 'Project not found.');
        return fn(req, res, req.profile.ownerId);
    }).catch(next);
    router.get('/', route(async (req, res, owner) => res.json({ projects: await store.listProjects(owner) })));
    router.post('/', route(async (req, res, owner) => {
        const project = await store.createProject(owner, projectFields(req.body));
        if (!project) throw new AtlasError(409, 'You can keep up to 20 projects. Delete one to add another.');
        res.status(201).json({ project });
    }));
    router.patch('/:project', route(async (req, res, owner) => {
        const project = await store.updateProject(owner, req.params.project, projectFields(req.body, true));
        if (!project) throw new AtlasError(404, 'Project not found.');
        res.json({ project });
    }));
    router.delete('/:project', route(async (req, res, owner) => {
        if (!await store.deleteProject(owner, req.params.project)) throw new AtlasError(404, 'Project not found.');
        res.sendStatus(204);
    }));
    return router;
}

module.exports = { createProjectRouter, projectFields };
