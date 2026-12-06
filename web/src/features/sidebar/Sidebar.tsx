import { useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton, Modal } from '../../components/Modal';
import { dateLabel } from '../../lib/constants';
import { activeProject, archiveChat, deleteChat, deleteProject, goHome, moveChat, newChat, openChat, saveProject, selectProject, setLibrary } from '../../state/actions';
import { setState, useApp, type Dialog } from '../../state/store';
import { exportMarkdown, printChat } from '../export/export';
import { useMobile } from '../../lib/media';

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();

function History() {
    const history = useApp(state => state.history);
    const historyError = useApp(state => state.historyError);
    const rawQuery = useApp(state => state.historyQuery);
    const current = useApp(state => state.chat?.id);
    const query = normalize(rawQuery).trim();
    const words = query.split(/\s+/).filter(Boolean);
    const matches = history.filter(chat => words.every(word => normalize(chat.title).includes(word)));
    return (
        <>
            <p id="search-count" className="sr-only" role="status" aria-live="polite">{query ? matches.length + ' matching conversation' + (matches.length === 1 ? '' : 's') : ''}</p>
            <div id="history" className="history">
                {!matches.length && (
                    <div className="history-empty"><Icon name={query ? 'search' : 'chat'} /><p>{historyError || (query ? 'No conversations found.' : 'A fresh start. Your chats will appear here.')}</p></div>
                )}
                {matches.map(chat => (
                    <button key={chat.id} type="button" className="history-item" title={chat.title} aria-current={chat.id === current ? 'true' : undefined} onClick={() => openChat(chat.id)}>
                        <Icon name="chat" />
                        <span className="history-item-details">
                            <span className="history-item-title">{chat.title}</span>
                            {chat.updatedAt && <span className="history-item-date">{dateLabel(chat.updatedAt)}</span>}
                        </span>
                    </button>
                ))}
            </div>
        </>
    );
}

function ProjectBar() {
    const signedIn = useApp(state => Boolean(state.identity));
    const projects = useApp(state => state.projects);
    const projectId = useApp(state => state.projectId);
    if (!signedIn) return null;
    return (
        <div className="project-bar" id="project-bar">
            <span data-icon="layers" aria-hidden="true"><Icon name="layers" /></span>
            <label className="sr-only" htmlFor="project-filter">Show chats from</label>
            <select id="project-filter" value={projectId} onChange={event => selectProject(event.target.value)}>
                <option value="">All chats</option>
                {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            {projectId && <IconButton icon="sliders" className="icon" id="edit-project" aria-label="Edit project" title="Edit project"
                onClick={() => setState({ dialog: { type: 'project', project: projects.find(project => project.id === projectId) } })} />}
            <IconButton icon="plus" className="icon" id="new-project" aria-label="New project" title="New project" disabled={projects.length >= 20}
                onClick={() => setState({ dialog: { type: 'project' } })} />
        </div>
    );
}

export function Sidebar() {
    const mobile = useMobile();
    const open = useApp(state => mobile ? state.mobileLibraryOpen : state.libraryOpen);
    const query = useApp(state => state.historyQuery);
    return (
        <aside className="library" id="library" aria-label="Conversation history" inert={!open}>
            <div className="brand">
                <button className="mark logo-home" type="button" aria-label="Atlas home" title="Atlas home" onClick={goHome}><Icon name="echo" /></button>
                <div><strong>Atlas</strong><span>BY ECHOSPHERE</span></div>
                <IconButton icon="chevron-left" className="icon desktop-close" id="hide-library" aria-label="Hide conversation history" onClick={() => setLibrary(false)} />
                <IconButton icon="x" className="icon mobile-close" id="close-library" aria-label="Close conversation history" onClick={() => setLibrary(false)} />
            </div>
            <button id="new-chat" className="new-chat" type="button" onClick={newChat}>
                <span className="new-chat-icon" data-icon="compose" aria-hidden="true"><Icon name="compose" /></span>
                <span className="new-chat-label">New chat</span>
                <span className="new-chat-plus" data-icon="plus" aria-hidden="true"><Icon name="plus" /></span>
            </button>
            <ProjectBar />
            <div className="history-search">
                <span data-icon="search" aria-hidden="true"><Icon name="search" /></span>
                <input id="history-search" type="search" aria-label="Search conversation history" placeholder="Find a conversation…" autoComplete="off"
                    value={query} onChange={event => setState({ historyQuery: event.target.value })}
                    onKeyDown={event => { if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); setState({ historyQuery: '' }); } }} />
                {query && <IconButton icon="x" className="icon" id="clear-history-search" aria-label="Clear chat search"
                    onClick={() => { setState({ historyQuery: '' }); document.getElementById('history-search')?.focus(); }} />}
            </div>
            <h2 className="small-heading">YOUR CHATS</h2>
            <History />
        </aside>
    );
}

export function ProjectDialog({ dialog }: { dialog: Extract<Dialog, { type: 'project' }> }) {
    const project = dialog.project;
    const [status, setStatus] = useState('');
    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        try {
            await saveProject(project?.id, { name: String(form.get('name') || ''), instructions: String(form.get('instructions') || '') });
            setState({ dialog: null });
        } catch (error) { setStatus((error as Error).message); }
    };
    const remove = async () => {
        if (!project || !window.confirm('Delete this project? Its chats and documents stay in your account.')) return;
        try { await deleteProject(project.id); setState({ dialog: null }); } catch (error) { setStatus((error as Error).message); }
    };
    return (
        <Modal id="project-dialog" title={project ? 'Edit project' : 'New project'} closeLabel="Close project">
            <form id="project-form" onSubmit={save}>
                <p className="dialog-note">Chats in a project share its instructions and documents. Atlas still checks every claim against sources.</p>
                <div className="filter-fields project-fields">
                    <label>Name<input name="name" maxLength={80} required placeholder="Job search 2027" defaultValue={project?.name || ''} autoFocus /></label>
                    <label>Instructions<textarea name="instructions" maxLength={1500} rows={6} defaultValue={project?.instructions || ''}
                        placeholder="I live in Tunis, prefer remote roles and answer in short bullet points." /></label>
                </div>
                <p id="project-status" className="dialog-note" role="status">{status}</p>
                <div className="dialog-actions">
                    {project && <IconButton icon="trash" label=" Delete project" className="quiet danger" id="delete-project" onClick={remove} />}
                    <button className="primary" type="submit"><Icon name="check" /> Save project</button>
                </div>
            </form>
        </Modal>
    );
}

export function ActionsDialog() {
    const chat = useApp(state => state.chat);
    const projects = useApp(state => state.projects);
    const signedIn = useApp(state => Boolean(state.identity));
    const temporary = useApp(state => state.temporary);
    if (!chat) return null;
    const close = () => setState({ dialog: null });
    return (
        <Modal id="actions-dialog" title="Conversation actions" icon="sliders" closeLabel="Close actions">
            <div className="action-list">
                <IconButton icon="download" label=" Download Markdown" id="export" onClick={() => { close(); exportMarkdown(chat); }} />
                <IconButton icon="printer" label=" Print or save as PDF" id="print" onClick={() => { close(); requestAnimationFrame(printChat); }} />
                {signedIn && !chat.temporary && projects.length > 0 && (
                    <label className="move-project" id="move-project-row">
                        <span data-icon="layers" aria-hidden="true"><Icon name="layers" /></span><span>Project</span>
                        <select id="move-project" value={chat.projectId || ''} onChange={event => moveChat(event.target.value)}>
                            <option value="">No project</option>
                            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
                        </select>
                    </label>
                )}
                {!temporary && !chat.archived && <IconButton icon="archive" label=" Archive chat" id="archive" onClick={archiveChat} />}
                <IconButton icon="trash" label=" Delete chat" className="quiet danger" id="delete" onClick={deleteChat} />
            </div>
        </Modal>
    );
}

export function ProjectChip() {
    const project = useApp(state => activeProject(state));
    return project ? <span id="project-chip" className="project-chip" title="Project instructions apply to this chat">{project.name}</span> : null;
}
