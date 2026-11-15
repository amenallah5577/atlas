const { AtlasError } = require('./research');
const IDLE = 30 * 60_000;
function createTemporaryStore({ clock = Date.now, onExpire = () => {} } = {}) {
    const chats = new Map();
    function expire() {
        for (const [id, chat] of chats) if (clock() - chat.touchedAt >= IDLE) {
            chats.delete(id); onExpire(chat);
        }
    }
    function get(owner, id) {
        expire();
        const chat = chats.get(id);
        if (!chat || chat.owner !== owner) return null;
        chat.touchedAt = clock();
        return chat;
    }
    function fit(chat, additions) {
        if (Buffer.byteLength(JSON.stringify([...chat.messages, ...additions])) > 500_000) throw new AtlasError(413, 'This temporary chat is full. Start another chat.');
    }
    const timer = setInterval(expire, 60_000); timer.unref();
    return {
        async get(owner, id) { return structuredClone(get(owner, id)); },
        async create(owner, id) {
            expire();
            if (chats.size >= 40 || [...chats.values()].filter(chat => chat.owner === owner).length >= 3) throw new AtlasError(429, 'Close an existing temporary chat before starting another.');
            const now = new Date(clock()).toISOString();
            const chat = { _id: id, owner, temporary: true, title: 'Temporary chat', messages: [], createdAt: now, updatedAt: now, touchedAt: clock() };
            chats.set(id, chat); return structuredClone(chat);
        },
        async lock(owner, id, run) { const chat = get(owner, id); if (!chat || chat.active) return false; chat.active = run; return true; },
        async beginRun(owner, id, run, title, message) { const chat = get(owner, id); if (!chat || chat.active !== run) return false; fit(chat, [message]); chat.messages.push(structuredClone(message)); chat.title = title; chat.lastRun = { id: run, state: 'running', messageId: message.id }; return true; },
        async finish(owner, id, run, title, messages, status) {
            const chat = get(owner, id); if (!chat || chat.active !== run) return false;
            const additions = messages.filter(message => !chat.messages.some(existing => existing.id === message.id)); fit(chat, additions);
            chat.active = null; chat.title = title; chat.messages.push(...structuredClone(additions)); chat.lastRun = status || { id: run, state: 'completed' };
            chat.updatedAt = new Date(clock()).toISOString(); return true;
        },
        async remove(owner, id) { const chat = get(owner, id); if (!chat) return false; chats.delete(id); onExpire(chat); return true; },
        clearOwner(owner) { for (const [id, chat] of chats) if (chat.owner === owner) { chats.delete(id); onExpire(chat); } },
        close() { clearInterval(timer); for (const chat of chats.values()) onExpire(chat); chats.clear(); }
    };
}
module.exports = { createTemporaryStore, IDLE };
