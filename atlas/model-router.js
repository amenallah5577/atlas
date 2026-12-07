const PROFILES = Object.freeze({
    quick: Object.freeze({ label: 'Quick', chatTokens: 1200, evidenceTokens: 1800, contextMessages: 8, contextChars: 6000, chatMs: 60_000, attemptMs: 30_000 }),
    detailed: Object.freeze({ label: 'Detailed', chatTokens: 4000, evidenceTokens: 3200, contextMessages: 20, contextChars: 16000, chatMs: 120_000, attemptMs: 75_000 })
});
// Free-plan Groq models. Each model has its own rate limits, so they also back each other up.
const GROQ_MODELS = new Set(['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']);
// Quick and Detailed use different models. Each list is tried in order; a busy, failing or
// unconfigured provider is skipped silently, so a reply still arrives while any free model is available.
const DEFAULTS = {
    groq: { quick: 'qwen/qwen3.8-27b', detailed: 'openai/gpt-oss-120b' },
    gemini: { quick: 'gemini-flash-lite-latest', detailed: 'gemini-flash-latest' },
    openrouter: { quick: 'google/gemma-4-31b-it:free', detailed: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
    ollama: { quick: 'qwen3.5:4b', detailed: 'qwen3.5:9b' }
};
const CHAINS = {
    quick: [['groq', 'quick'], ['gemini', 'quick'], ['openrouter', 'quick'], ['groq', 'openai/gpt-oss-20b'], ['gemini', 'detailed']],
    detailed: [['groq', 'detailed'], ['openrouter', 'detailed'], ['gemini', 'detailed'], ['groq', 'quick'], ['openrouter', 'quick'], ['gemini', 'quick']]
};
// Second choices when a preferred OpenRouter free endpoint leaves the catalogue.
const OPENROUTER_ALTERNATES = {
    quick: ['google/gemma-4-26b-a4b-it:free'],
    detailed: ['nvidia/nemotron-3-super-120b-a12b:free', 'google/gemma-4-31b-it:free']
};
// Conservative local ceilings, kept just under each free plan; the provider's own 429 is still honoured.
const LIMITS = {
    groq: { minute: 28, minuteTokens: 7500, day: 950, dayTokens: 190_000 },
    'gemini-flash-lite-latest': { minute: 14, day: 480 },
    gemini: { minute: 9, day: 240 },
    openrouter: { minute: 16, day: 45 }
};
const ENDPOINTS = {
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions'
};
const NAMES = { groq: 'Groq', gemini: 'Gemini', openrouter: 'OpenRouter' };
const profileFor = depth => PROFILES[depth === 'detailed' ? 'detailed' : 'quick'];

function conversationContext(messages, depth) {
    const profile = profileFor(depth);
    let remaining = profile.contextChars;
    const result = [];
    for (const message of messages.slice(-profile.contextMessages).reverse()) {
        if (!['user', 'assistant'].includes(message.role) || remaining < 100) continue;
        const report = message.report;
        const evidenceSummary = report ? [
            ...(report.findings || []).map(item => item.text), ...(report.assessments || []).map(item => item.text),
            ...(report.listings || []).map(item => Object.entries(item.fields || {}).map(([key, value]) => key + ': ' + value.text).join('; '))
        ].join('\n') : '';
        const text = [message.text || '', evidenceSummary].filter(Boolean).join('\n').trim();
        if (!text) continue;
        const content = text.slice(0, Math.min(remaining, depth === 'detailed' ? 4000 : 1800));
        remaining -= content.length;
        result.unshift({ role: message.role, content });
    }
    return result;
}

const bytes = value => Buffer.byteLength(JSON.stringify(value));

function createModelRouter({ env, store, request, AtlasError }) {
    const local = env.ATLAS_LLM_PROVIDER === 'ollama';
    const cooling = new Map();
    let catalogue, catalogueAt = 0, pendingCatalogue, localActive = false;
    const keyFor = provider => env['ATLAS_' + provider.toUpperCase() + '_API_KEY'];
    const cloudProviders = () => env.ATLAS_FREE_PROVIDERS_CONFIRMED === 'true' ? ['groq', 'gemini', 'openrouter'].filter(keyFor) : [];

    function localModel(depth, purpose) {
        const mode = depth === 'detailed' && purpose !== 'plan' ? 'detailed' : 'quick';
        const model = env['ATLAS_OLLAMA_' + mode.toUpperCase() + '_MODEL'] || env.ATLAS_OLLAMA_MODEL || DEFAULTS.ollama[mode];
        if (typeof model !== 'string' || !/^[a-z0-9_.:/-]{1,120}$/i.test(model) || /cloud/i.test(model)) {
            throw new AtlasError(503, 'Choose an installed local Ollama model.');
        }
        return model;
    }
    function allowed(provider, model) {
        if (provider === 'groq') return GROQ_MODELS.has(model);
        if (provider === 'openrouter') return /^[a-z0-9_.-]+\/[a-z0-9_.-]+:free$/i.test(model || '');
        return /^gemini-[a-z0-9.-]{1,60}$/i.test(model || '');
    }
    /** Ordered provider/model attempts for one request. A server override for a provider is tried first. */
    function candidates(depth, purpose) {
        const mode = depth === 'detailed' && purpose !== 'plan' ? 'detailed' : 'quick';
        const configured = cloudProviders(), list = [], seen = new Set();
        const add = (provider, model, alternates = []) => {
            const id = provider + ':' + model;
            if (!configured.includes(provider) || seen.has(id) || !allowed(provider, model)) return;
            seen.add(id);
            list.push({ provider, model, alternates });
        };
        for (const [provider, choice] of CHAINS[mode]) {
            const slot = DEFAULTS[provider][choice] ? choice : null;
            const override = slot && env['ATLAS_' + provider.toUpperCase() + '_' + slot.toUpperCase() + '_MODEL'];
            if (override && override !== DEFAULTS[provider][slot]) add(provider, override);
            add(provider, slot ? DEFAULTS[provider][slot] : choice, provider === 'openrouter' && slot ? OPENROUTER_ALTERNATES[slot] : []);
        }
        return list;
    }
    function ready(depth = 'quick') {
        if (local) return localModel(depth);
        if (env.ATLAS_FREE_PROVIDERS_CONFIRMED !== 'true' || !cloudProviders().length) {
            throw new AtlasError(503, 'Configure a confirmed free-plan Groq, Gemini or OpenRouter key, or use local Ollama models.');
        }
    }
    async function freeCatalogue(signal) {
        if (catalogue && Date.now() - catalogueAt < 10 * 60_000) return catalogue;
        if (!pendingCatalogue) pendingCatalogue = (async () => {
            const response = await request('https://openrouter.ai/api/v1/models', { signal, redirect: 'error' });
            if (!response.ok) throw new AtlasError(503, 'The OpenRouter model catalogue is unavailable.');
            const data = await response.json();
            if (!Array.isArray(data.data)) throw new AtlasError(503, 'The OpenRouter model catalogue is unavailable.');
            catalogue = data.data;
            catalogueAt = Date.now();
            return catalogue;
        })().finally(() => { pendingCatalogue = null; });
        return pendingCatalogue;
    }
    const zero = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number(value) === 0;
    /** Returns the first OpenRouter model that the live catalogue lists at zero price on every meter, or null. */
    async function freeOpenRouterModel(attempt, signal) {
        const list = await freeCatalogue(signal);
        for (const model of [attempt.model, ...attempt.alternates]) {
            const metadata = list.find(item => item.id === model);
            if (allowed('openrouter', model) && metadata?.pricing && zero(metadata.pricing.prompt) && zero(metadata.pricing.completion) &&
                Object.values(metadata.pricing).every(zero)) return { model, metadata };
        }
        return null;
    }
    async function reserve(provider, model, estimate) {
        const limits = LIMITS[model] || LIMITS[provider];
        const prefix = provider === 'openrouter' ? 'openrouter-' : provider + '-' + model + '-';
        await store.reserve(prefix + 'requests', 'minute', 1, limits.minute);
        if (limits.minuteTokens) await store.reserve(prefix + 'tokens', 'minute', estimate, limits.minuteTokens);
        await store.reserve(prefix + 'requests', 'day', 1, Number(env['ATLAS_' + provider.toUpperCase() + '_DAILY_REQUESTS']) || limits.day);
        if (limits.dayTokens) await store.reserve(prefix + 'tokens', 'day', estimate, limits.dayTokens);
    }
    const cool = (id, seconds) => cooling.set(id, Math.max(cooling.get(id) || 0, Date.now() + seconds * 1000));
    const coolingFor = id => Math.max(0, ((cooling.get(id) || 0) - Date.now()) / 1000);

    async function completeLocal(messages, structured, signal, depth, purpose, maxTokens) {
        const model = localModel(depth, purpose);
        if (localActive) throw new AtlasError(429, 'The local model is busy. Try again shortly.', 5);
        localActive = true;
        try {
            let tags;
            try { tags = await request('http://127.0.0.1:11434/api/tags', { signal, redirect: 'error' }); }
            catch (error) { if (signal.aborted) throw error; throw new AtlasError(503, 'Start Ollama to connect the local models.'); }
            if (!tags.ok) throw new AtlasError(503, 'Start Ollama to connect the local models.');
            const installed = (await tags.json()).models?.find(item => item.name === model);
            if (!installed || installed.remote_host || installed.remote_model) throw new AtlasError(503, 'Install the configured local model with ollama pull ' + model + '.');
            const response = await request('http://127.0.0.1:11434/api/chat', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, redirect: 'error',
                body: JSON.stringify({ model, messages, stream: false, keep_alive: '5m',
                    ...(/^qwen3(?:\.5)?:/i.test(model) ? { think: depth === 'detailed' && !structured } : {}),
                    options: { temperature: 0.4, num_ctx: depth === 'detailed' ? 12288 : 8192, num_predict: maxTokens },
                    ...(structured ? { format: 'json' } : {}) })
            });
            if (!response.ok) throw new AtlasError(502, 'The local model could not complete the request.');
            const data = await response.json();
            const content = data.message?.content;
            if (typeof content !== 'string' || !content.trim()) throw new AtlasError(502, 'The local model returned no final answer. Try a shorter request.');
            return { content, tokens: (data.eval_count || 0) + (data.prompt_eval_count || 0), provider: 'ollama', model, truncated: data.done_reason === 'length' };
        } finally { localActive = false; }
    }

    /** Builds the provider request. Returns null when the request cannot fit this provider's free limits. */
    function buildRequest(provider, model, messages, structured, schema, depth, purpose, metadata, withFormat) {
        const profile = profileFor(depth);
        let maxTokens = purpose === 'plan' ? 550 : structured ? profile.evidenceTokens : profile.chatTokens;
        const reasoning = purpose === 'plan' || purpose === 'route' || (structured && schema) ? 'low' : depth === 'detailed' ? 'high' : 'low';
        const strict = provider === 'groq' && model.startsWith('openai/gpt-oss') && schema;
        // Providers without strict schema support still get the exact shape in the instructions.
        if (structured && schema && !strict) messages = [...messages, { role: 'system', content: 'Return only one JSON object matching this JSON Schema: ' + JSON.stringify(schema) }];
        if (provider === 'groq') {
            // Groq's free plan allows about 8,000 tokens a minute: keep the system message and the current question, drop the oldest context first.
            while (!structured && messages.length > 2 && bytes(messages) > 12_000) messages = [messages[0], ...messages.slice(2)];
            maxTokens = Math.min(maxTokens, 7400 - Math.ceil((bytes(messages) + (strict ? bytes(schema) : 0)) / 2));
            if (maxTokens < 550) return null;
            const body = { model, messages, max_completion_tokens: maxTokens,
                ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: reasoning, include_reasoning: false } : { reasoning_format: 'hidden' }),
                ...(structured && withFormat ? { response_format: strict ? { type: 'json_schema', json_schema: { name: 'atlas_' + purpose, strict: true, schema } } : { type: 'json_object' } } : {}) };
            return { body, estimate: Math.ceil(bytes(messages) / 2) + maxTokens + 100 };
        }
        while (messages.length > 2 && bytes(messages) > 120_000) messages = [messages[0], ...messages.slice(2)];
        if (provider === 'gemini') {
            // Gemini counts its thinking toward the output limit, so leave room for it.
            const body = { model, messages, max_tokens: maxTokens + (reasoning === 'high' ? 8192 : 1024), reasoning_effort: reasoning,
                ...(structured && withFormat ? { response_format: { type: 'json_object' } } : {}) };
            return { body, estimate: 0 };
        }
        const body = { model, messages, max_tokens: maxTokens,
            provider: { allow_fallbacks: false, max_price: { prompt: 0, completion: 0 } },
            ...(metadata?.supported_parameters?.includes('reasoning') ? { reasoning: { effort: reasoning, exclude: true } } : {}),
            ...(structured && withFormat && metadata?.supported_parameters?.includes('response_format') ? { response_format: { type: 'json_object' } } : {}) };
        return { body, estimate: 0 };
    }

    /** One provider attempt. Throws { skip, seconds } for anything that should move on to the next model. */
    async function attempt(candidate, messages, structured, signal, { depth, purpose, schema }) {
        const id = candidate.provider + ':' + candidate.model;
        if (coolingFor(candidate.provider)) throw { skip: 'provider-unavailable' };
        if (coolingFor(id)) throw { skip: 'cooling', seconds: coolingFor(id) };
        let { provider, model } = candidate, metadata;
        if (provider === 'openrouter') {
            let found;
            try { found = await freeOpenRouterModel(candidate, signal); }
            catch (error) { if (signal.aborted) throw error; cool('openrouter', 120); throw { skip: 'catalogue' }; }
            if (!found) throw { skip: 'not-free' };
            ({ model, metadata } = found);
        }
        // Optional settings (JSON mode, reasoning level) are dropped and retried once each if a provider rejects them.
        let withFormat = true, withReasoning = true;
        for (let tries = 0; tries < 3; tries++) {
            const built = buildRequest(provider, model, messages, structured, schema, depth, purpose, metadata, withFormat);
            if (!withReasoning && built) for (const key of ['reasoning_effort', 'reasoning', 'reasoning_format', 'include_reasoning']) delete built.body[key];
            if (!built) throw { skip: 'too-large' };
            try { await reserve(provider, model, built.estimate); }
            catch (error) { if (error.status === 429) throw { skip: 'local-limit', seconds: Math.max(1, Number(error.retryAfter) || 60) }; throw error; }
            const timeout = AbortSignal.timeout(profileFor(depth).attemptMs);
            let response;
            try {
                response = await request(ENDPOINTS[provider], {
                    method: 'POST', signal: AbortSignal.any([signal, timeout]), redirect: 'error',
                    headers: { Authorization: 'Bearer ' + keyFor(provider), 'Content-Type': 'application/json' },
                    body: JSON.stringify(built.body)
                });
            } catch (error) {
                if (signal.aborted) throw error;
                cool(provider + ':' + model, 60);
                throw { skip: timeout.aborted ? 'timeout' : 'network', seconds: 60 };
            }
            if (response.ok) {
                const data = await response.json().catch(() => null);
                const choice = data?.choices?.[0], content = choice?.message?.content;
                if (typeof content !== 'string' || !content.trim()) { cool(provider + ':' + model, 30); throw { skip: 'empty', seconds: 30 }; }
                return { content, tokens: Number(data.usage?.total_tokens) || 0, provider, model, truncated: choice.finish_reason === 'length' };
            }
            const status = response.status;
            const detail = await Promise.resolve(response.text?.()).catch(() => '') || '';
            if (status === 400 && structured && withFormat && /response_format|json|schema/i.test(detail)) { withFormat = false; continue; }
            if (status === 400 && withReasoning && /reason|thinking/i.test(detail)) { withReasoning = false; continue; }
            if (status === 429 || status === 402) {
                const header = response.headers?.get?.('retry-after');
                const daily = /per[ _-]?day|daily|RPD|TPD|quota/i.test(detail);
                const seconds = Math.min(3600, Math.max(1, Number(header) || (Date.parse(header) - Date.now()) / 1000 || (daily ? 3600 : 60)));
                cool(provider + ':' + model, seconds);
                throw { skip: 'rate-limit', seconds };
            }
            if ([401, 403].includes(status)) { cool(provider, 600); throw { skip: 'key-rejected', rejected: NAMES[provider] }; }
            if (status === 404 || status === 400) { cool(provider + ':' + model, 3600); throw { skip: 'unavailable', seconds: 3600 }; }
            cool(provider + ':' + model, 30);
            throw { skip: 'provider-error', seconds: 30 };
        }
        throw { skip: 'format' };
    }

    return {
        ready,
        candidates,
        description() {
            try {
                ready();
                if (local) return { provider: 'ollama', configured: true, quick: localModel('quick'), detailed: localModel('detailed') };
                const first = depth => candidates(depth, 'answer')[0];
                return { provider: first('quick')?.provider, providers: cloudProviders(), configured: true,
                    quick: first('quick')?.model, detailed: first('detailed')?.model };
            } catch (error) { return { configured: false, error: error.message }; }
        },
        async complete(messages, structured, signal, { depth = 'quick', purpose = 'answer', schema } = {}) {
            ready(depth);
            signal.throwIfAborted();
            if (local) {
                const profile = profileFor(depth);
                return completeLocal(messages, structured, signal, depth, purpose, purpose === 'plan' ? 550 : structured ? profile.evidenceTokens : profile.chatTokens);
            }
            const list = candidates(depth, purpose);
            let retryAfter = Infinity, limited = false, rejected = '';
            for (const candidate of list) {
                try { return await attempt(candidate, messages, structured, signal, { depth, purpose, schema }); }
                catch (error) {
                    if (!error?.skip) throw error;
                    if (error.seconds) { limited = true; retryAfter = Math.min(retryAfter, error.seconds); }
                    if (error.rejected) rejected = error.rejected;
                }
            }
            if (rejected && !limited) throw new AtlasError(503, 'The Atlas ' + rejected + ' key was rejected. Check the server configuration.');
            if (limited) throw new AtlasError(429, 'Atlas is handling a lot of requests right now. Please try again in a moment.', Math.ceil(Math.min(retryAfter, 120)));
            throw new AtlasError(503, 'No configured model can take this request. Check the server configuration.');
        }
    };
}
module.exports = { PROFILES, DEFAULTS, CHAINS, profileFor, conversationContext, createModelRouter };
