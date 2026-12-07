require('dotenv').config();
const { providerClients } = require('../atlas/research');

// Lists the models Atlas would try for Quick and Detailed, in order, and checks each one is available.
// It reads model catalogues only: no inference request is sent.
const CATALOGUES = {
    groq: 'https://api.groq.com/openai/v1/models',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
    openrouter: 'https://openrouter.ai/api/v1/models'
};
const zero = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number(value) === 0;

async function main() {
    const clients = providerClients({ env: process.env, store: {} });
    const configuration = clients.describe();
    if (!configuration.configured) throw new Error(configuration.error);
    if (configuration.provider === 'ollama') {
        const tags = await (await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(15_000) })).json();
        for (const depth of ['quick', 'detailed']) {
            const entry = tags.models?.find(item => item.name === configuration[depth]);
            if (!entry || entry.remote_host || entry.remote_model) throw new Error('The ' + depth + ' local model is not installed: ' + configuration[depth]);
            console.log(depth + ': ollama / ' + configuration[depth] + ' (available)');
        }
        return;
    }
    const lists = {};
    for (const provider of configuration.providers) {
        try {
            const response = await fetch(CATALOGUES[provider], { headers: { Authorization: 'Bearer ' + process.env['ATLAS_' + provider.toUpperCase() + '_API_KEY'] }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
            lists[provider] = response.ok ? (await response.json()).data || [] : null;
            if (!response.ok) console.log(provider + ': catalogue check failed (HTTP ' + response.status + ')');
        } catch (error) { lists[provider] = null; console.log(provider + ': catalogue check failed (' + error.message + ')'); }
    }
    let usable = 0;
    for (const depth of ['quick', 'detailed']) {
        console.log(depth[0].toUpperCase() + depth.slice(1) + ', in the order Atlas tries them:');
        for (const { provider, model, alternates } of clients.candidates(depth)) {
            const list = lists[provider];
            const ids = [model, ...(alternates || [])];
            const entry = list && ids.map(id => list.find(item => item.id === id || item.id === 'models/' + id)).find(Boolean);
            const free = provider !== 'openrouter' || (entry?.pricing && zero(entry.pricing.prompt) && zero(entry.pricing.completion) && Object.values(entry.pricing).every(zero));
            const state = !list ? 'not checked' : entry && free ? 'available' : entry ? 'not free, skipped' : 'unavailable, skipped';
            if (state === 'available') usable++;
            console.log('  ' + provider + ' / ' + (entry?.id?.replace(/^models\//, '') || model) + ' (' + state + ')');
        }
    }
    if (!usable) throw new Error('No configured model is available.');
    console.log('Checked catalogues only. No inference requests or paid fallbacks were made.');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
