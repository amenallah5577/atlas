import { api, discardTemporary, explain, requestSignal, type ApiError } from '../api/client';
import type { Chat, ChatSummary, LibraryDocument, Message, Project, RunStatus } from '../api/types';
import { DOCUMENT_FILE, MAX_UPLOAD } from '../lib/constants';
import { createSseParser } from '../lib/sse';
import { depthPreference } from './depth';
import { busy, feedback, focusComposer, getState, setState, type Draft } from './store';

const isMobile = () => matchMedia('(max-width: 800px)').matches;
export const showError = (error: unknown) => { const message = explain(error); if (message) feedback(message); };

export function resetDraft() {
    setState({ text: '', mode: 'auto', filters: {}, file: null, documents: [], clientId: null });
}
/** Invalidates every pending async step that belongs to the previous view (chat switch, new chat, sign-out). */
export function leaveView() {
    setState(current => ({ view: current.view + 1, run: null, submitting: false, draft: null, feedback: '', replyId: undefined }));
    resetDraft();
}
export function closeTemporaryChat() {
    const { chat } = getState();
    if (chat?.temporary) discardTemporary(chat.id);
}
// Runs after React commits the store update (which also clears `inert` on the target).
const focusAfterRender = (id: string) => setTimeout(() => document.getElementById(id)?.focus(), 0);
export function setLibrary(open: boolean) {
    if (isMobile()) {
        setState({ mobileLibraryOpen: open });
        focusAfterRender(open ? 'close-library' : 'open-library');
    } else {
        setState({ libraryOpen: open });
        try { localStorage.setItem('atlas-library-open', String(open)); } catch { /* The current view still remembers the choice. */ }
        if (!open) focusAfterRender('open-library');
    }
}
export function newChat() {
    closeTemporaryChat();
    leaveView();
    setState({ chat: null });
    if (isMobile()) setLibrary(false);
    focusComposer();
}
export function goHome() { newChat(); loadHistory(); }

export async function loadHistory() {
    const signal = requestSignal(), { projectId } = getState();
    try {
        const list = await api<ChatSummary[]>('/conversations' + (projectId ? '?projectId=' + encodeURIComponent(projectId) : ''));
        if (!signal.aborted) setState({ history: list, historyError: '' });
    } catch (error) {
        if (!signal.aborted) setState({ historyError: (error as Error).message });
    }
}

export async function openChat(id: string) {
    if (getState().chat?.id !== id) closeTemporaryChat();
    leaveView();
    const view = getState().view;
    try {
        const chat = await api<Chat>('/conversations/' + id);
        if (view !== getState().view) return;
        setState({ chat, temporary: chat.temporary === true });
        if (chat.archived) feedback('This chat is archived. Restore it in Settings to continue the conversation.');
        else if (chat.lastRun?.error && ['failed', 'interrupted', 'cancelled'].includes(chat.lastRun.state)) feedback(chat.lastRun.error);
        if (isMobile()) setLibrary(false);
        if (chat.run) watch(chat.run, view);
    } catch (error) {
        if (view === getState().view) showError(error);
    }
}

function restoreDraft(draft: Draft, saved = false) {
    const current = getState();
    if (draft.refresh || current.text || current.file || current.mode !== 'auto') return;
    depthPreference.restore(draft.depth, draft.depthRevision);
    setState({ text: draft.text, mode: draft.mode, filters: draft.filters, file: draft.file, clientId: saved ? null : draft.clientId });
}

async function finishWatch(id: string, view: number, data: RunStatus) {
    const draft = getState().draft;
    setState({ run: null, draft: null });
    const chatId = getState().chat!.id;
    const fresh = await api<Chat>('/conversations/' + chatId).catch(() => null);
    if (view !== getState().view) return;
    let chat = fresh || { ...getState().chat!, messages: [...getState().chat!.messages] };
    if (!fresh && data.userMessage && !chat.messages.some(item => item.id === data.userMessage!.id)) chat.messages.push(data.userMessage);
    if (data.report) {
        if (!chat.messages.some(item => item.id === id)) {
            chat = { ...chat, messages: [...chat.messages, { id, role: 'assistant', replyTo: data.userMessage?.id, text: data.report.text, report: data.report }] };
        }
        setState({ chat, replyId: id });
        if (data.state !== 'completed' && draft) restoreDraft(draft, true);
        loadHistory();
    } else {
        setState({ chat });
        if (draft) restoreDraft(draft, true);
    }
    if (data.state === 'completed' && data.report) notifyReply(data.report.text);
    if (data.error) showError(Object.assign(new Error(data.error), { retryAfter: data.retryAfter }));
}

const updateRun = (id: string, patch: Partial<NonNullable<ReturnType<typeof getState>['run']>>) =>
    setState(current => current.run?.id === id ? { run: { ...current.run, ...patch } } : {});

/** Follows the run over server-sent events. Returns the final status, 'left' when the view changed, or null to fall back to polling. */
async function streamRun(id: string, view: number): Promise<RunStatus | 'left' | null> {
    const response = await fetch('/api/atlas/runs/' + id + '/events', { headers: { Accept: 'text/event-stream' }, signal: requestSignal(), credentials: 'same-origin' });
    if (!response.ok || !response.body || !/event-stream/.test(response.headers.get('content-type') || '')) return null;
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const parse = createSseParser();
    for (;;) {
        const { value, done } = await reader.read();
        if (view !== getState().view || getState().run?.id !== id) { reader.cancel().catch(() => {}); return 'left'; }
        if (done) return null;
        for (const { event, data } of parse(value)) {
            if (event === 'done') { reader.cancel().catch(() => {}); return data as RunStatus; }
            if (event === 'snapshot') {
                const snapshot = data as RunStatus;
                const run = getState().run!;
                updateRun(id, { stage: snapshot.stage, ...(snapshot.started ? { started: snapshot.started } : {}),
                    ...(!run.userMessage && snapshot.userMessage ? { userMessage: snapshot.userMessage } : {}) });
            } else if (event === 'stage') updateRun(id, { stage: String(data) });
            else if (event === 'sources') updateRun(id, { sources: typeof data === 'number' ? data : Array.isArray(data) ? data.length : Number((data as { count?: number })?.count) || 0 });
        }
    }
}

export async function watch(id: string, view: number, userMessage?: Message) {
    setState({ run: { id, userMessage, started: Date.now(), sources: 0 }, animateSent: Boolean(userMessage) });
    try {
        const data = await streamRun(id, view);
        if (data === 'left' || view !== getState().view) return;
        if (data) return finishWatch(id, view, data);
    } catch (error) {
        if (view !== getState().view || (error as Error).name === 'AbortError') return;
    }
    for (let failures = 0; view === getState().view && getState().run?.id === id;) {
        try {
            const data = await api<RunStatus>('/runs/' + id);
            if (view !== getState().view) return;
            if (data.state !== 'running') return finishWatch(id, view, data);
            failures = 0;
            const run = getState().run!;
            updateRun(id, { stage: data.stage, ...(data.started ? { started: data.started } : {}),
                ...(!run.userMessage && data.userMessage ? { userMessage: data.userMessage } : {}) });
        } catch (error) {
            if (view !== getState().view) return;
            if (++failures >= 3) {
                const draft = getState().draft;
                setState({ run: null, draft: null });
                if (draft) restoreDraft(draft);
                showError(error);
                return;
            }
        }
        await new Promise(resolve => setTimeout(resolve, 850));
    }
}

export async function submit(refresh = '') {
    const current = getState();
    if (busy(current)) return;
    if (current.chat?.archived) { feedback('Restore this chat from Settings → Archived chats before sending another message.'); return; }
    const draft: Draft = { text: current.text.trim(), mode: current.mode, depth: current.depth, depthRevision: depthPreference.revision,
        filters: current.filters, file: current.file, documents: current.documents, refresh,
        clientId: refresh ? crypto.randomUUID() : current.clientId || crypto.randomUUID() };
    if (!draft.text && !draft.file && !draft.documents.length && !refresh && !draft.filters.role && !draft.filters.product) {
        feedback('Enter a message or add search details.');
        focusComposer();
        return;
    }
    const view = current.view;
    setState({ submitting: true, feedback: '' });
    try {
        if (!getState().chat) {
            const { temporary, projectId } = getState();
            const chat = await api<Chat>('/conversations', { method: 'POST', json: { temporary, ...(projectId && !temporary ? { projectId } : {}) } });
            if (view !== getState().view) return;
            setState({ chat });
        }
        const form = new FormData();
        for (const key of ['text', 'mode', 'depth', 'clientId', 'refresh'] as const) form.append(key, String(draft[key]));
        form.append('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
        form.append('filters', JSON.stringify(draft.filters));
        if (draft.file && !refresh) form.append('file', draft.file);
        if (draft.documents.length && !refresh) form.append('documentIds', JSON.stringify(draft.documents.map(doc => doc.id)));
        const result = await api<{ run?: string; saved?: boolean }>('/conversations/' + getState().chat!.id + '/messages', { method: 'POST', body: form });
        if (view !== getState().view) return;
        setState({ submitting: false });
        if (!refresh) resetDraft();
        if (result.saved) { await openChat(getState().chat!.id); return; }
        setState({ draft });
        watch(result.run!, view, refresh ? undefined : {
            id: draft.clientId, role: 'user',
            text: draft.text || draft.filters.role || draft.filters.product || (draft.file || draft.documents.length ? 'Summarize this document.' : ''),
            filters: draft.filters, attachment: draft.file?.name, ...(draft.documents.length ? { documents: draft.documents } : {})
        });
    } catch (error) {
        if (view !== getState().view) return;
        setState({ submitting: false, ...(refresh ? {} : { clientId: draft.clientId }) });
        showError(error);
        const clarification = (error as ApiError).clarification;
        if (clarification) setState({ dialog: { type: 'filters', mode: clarification.mode, note: (error as Error).message } });
    }
}

export function ask(question: string) {
    if (busy()) return;
    setState({ text: question, clientId: null });
    submit();
}

export async function stopRun() {
    const { run } = getState();
    if (!run) return;
    try { await api('/runs/' + run.id, { method: 'DELETE' }); } catch (error) { showError(error); }
}

export function attachFile(file: File | undefined | null): boolean {
    if (!file) return false;
    if (!DOCUMENT_FILE.test(file.name) || file.size > MAX_UPLOAD) {
        feedback('Choose a PDF, Word, text, Markdown or CSV file under 5 MB.');
        return false;
    }
    setState({ file, documents: [], clientId: null, feedback: '' });
    return true;
}

export function notifyReply(text: string) {
    const { preferences } = getState();
    if (!preferences.replyNotifications) return;
    feedback('Atlas has finished your reply.');
    if (document.visibilityState === 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
    try {
        const note = new Notification('Atlas reply ready', { body: preferences.notificationPreview ? String(text || '').slice(0, 160) : 'Open Atlas to read your reply.',
            icon: '/atlas-mark.svg', tag: 'atlas-reply' });
        note.onclick = () => { window.focus(); note.close(); };
    } catch { /* The in-app notification remains available. */ }
}

// Conversation actions
export async function archiveChat() {
    const { chat, view } = getState();
    if (!chat) return;
    try {
        await api('/conversations/' + chat.id, { method: 'PATCH', json: { archived: true } });
        if (view !== getState().view) return;
        setState({ dialog: null });
        newChat();
        await loadHistory();
        feedback('Chat archived. You can restore it from Settings → Archived chats.');
    } catch (error) { setState({ dialog: null }); showError(error); }
}
export async function deleteChat() {
    const { chat, view, preferences } = getState();
    if (!chat || (preferences.confirmBeforeDelete && !window.confirm('Delete this conversation and its saved evidence?'))) return;
    try {
        await api('/conversations/' + chat.id, { method: 'DELETE' });
        if (view !== getState().view) return;
        setState({ dialog: null });
        newChat();
        loadHistory();
    } catch (error) { setState({ dialog: null }); showError(error); }
}

// Projects
export async function loadProjects() {
    const identity = getState().identity;
    if (!identity) { setState({ projects: [] }); return; }
    try {
        const { projects } = await api<{ projects: Project[] }>('/projects');
        if (identity === getState().identity) setState(current => ({ projects, projectId: projects.some(p => p.id === current.projectId) ? current.projectId : '' }));
    } catch { if (identity === getState().identity) setState({ projects: [] }); }
}
export async function saveProject(id: string | undefined, fields: { name: string; instructions: string }) {
    const { project } = await api<{ project: Project }>('/projects' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST', json: fields });
    await loadProjects();
    if (!id) { setState({ projectId: project.id }); newChat(); }
    loadHistory();
    feedback(id ? 'Project saved.' : 'Project created. New chats here use its instructions.');
}
export async function deleteProject(id: string) {
    await api('/projects/' + id, { method: 'DELETE' });
    setState(current => ({ projectId: '', chat: current.chat?.projectId === id ? { ...current.chat, projectId: null } : current.chat }));
    await loadProjects();
    loadHistory();
}
export function selectProject(projectId: string) {
    if (busy()) return;
    setState({ projectId, temporary: false });
    newChat();
    loadHistory();
}
export async function moveChat(projectId: string) {
    const { chat } = getState();
    if (!chat) return;
    try {
        const moved = await api<Chat>('/conversations/' + chat.id + '/project', { method: 'PATCH', json: { projectId: projectId || null } });
        setState(current => ({ chat: current.chat ? { ...current.chat, projectId: moved.projectId } : null }));
        loadHistory();
        const name = getState().projects.find(item => item.id === moved.projectId)?.name;
        feedback(moved.projectId ? 'Chat moved to ' + (name || 'the project') + '.' : 'Chat removed from its project.');
    } catch (error) { showError(error); }
}
export function activeProject(current = getState()) {
    const id = current.chat ? current.chat.projectId : current.projectId;
    return current.temporary ? null : current.projects.find(project => project.id === id) || null;
}

// Library
export async function loadDocuments() {
    const { documents } = await api<{ documents: LibraryDocument[] }>('/documents');
    setState({ libraryDocuments: documents });
}
export async function uploadDocument(file: File) {
    const form = new FormData();
    form.append('file', file);
    const project = activeProject();
    if (project) form.append('projectId', project.id);
    const { document: doc } = await api<{ document: LibraryDocument }>('/documents', { method: 'POST', body: form });
    setState(current => current.documents.length < 3 && !current.documents.some(item => item.id === doc.id)
        ? { documents: [...current.documents, { id: doc.id, title: doc.title }] } : {});
    await loadDocuments();
    return doc;
}
export async function deleteDocument(doc: LibraryDocument) {
    await api('/documents/' + doc.id, { method: 'DELETE' });
    setState(current => ({ documents: current.documents.filter(item => item.id !== doc.id), libraryDocuments: current.libraryDocuments.filter(item => item.id !== doc.id) }));
}
