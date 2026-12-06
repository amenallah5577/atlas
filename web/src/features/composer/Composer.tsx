import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { LibraryDocument } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { IconButton, Modal } from '../../components/Modal';
import { controls, DOCUMENT_FILE, kindName, MAX_UPLOAD, placeholders, typeName } from '../../lib/constants';
import type { Depth } from '../../lib/depth';
import { attachFile, deleteDocument, loadDocuments, stopRun, submit, uploadDocument } from '../../state/actions';
import { depthPreference } from '../../state/depth';
import { busy, focusComposer, getState, setState, useApp, type Dialog } from '../../state/store';

const ACCEPT = '.pdf,.docx,.txt,.md,.csv';

function Chip({ icon, label, removeLabel, onEdit, onRemove }: { icon: IconName; label: string; removeLabel: string; onEdit?: () => void; onRemove: () => void }) {
    return (
        <span className="chip">
            <Icon name={icon} />
            {onEdit ? <button type="button" className="chip-label" onClick={onEdit}>{label}</button> : <span className="chip-label">{label}</span>}
            <button type="button" className="chip-remove" aria-label={removeLabel} title={removeLabel} onClick={onRemove}><Icon name="x" /></button>
        </span>
    );
}

function DraftChips() {
    const mode = useApp(state => state.mode);
    const filters = useApp(state => state.filters);
    const file = useApp(state => state.file);
    const documents = useApp(state => state.documents);
    const filterMode = mode === 'jobs' || mode === 'marketplace' ? mode : null;
    const summary = Object.values(filters).filter(Boolean).join(' · ');
    if (!filterMode && !file && !documents.length) return null;
    return (
        <div id="draft-chips" className="draft-chips">
            {filterMode && <Chip icon="sliders" label={kindName[filterMode] + (summary ? ' · ' + summary : ' · Edit filters')} removeLabel="Clear research filters"
                onEdit={() => setState({ dialog: { type: 'filters', mode: filterMode } })} onRemove={() => setState({ mode: 'auto', filters: {} })} />}
            {file && <Chip icon="paperclip" label={'Document · ' + file.name} removeLabel={'Remove document ' + file.name} onRemove={() => setState({ file: null })} />}
            {documents.map(doc => (
                <Chip key={doc.id} icon="file" label={'Library · ' + doc.title} removeLabel={'Stop using ' + doc.title}
                    onRemove={() => setState(current => ({ documents: current.documents.filter(item => item.id !== doc.id) }))} />
            ))}
        </div>
    );
}

export function Composer() {
    const text = useApp(state => state.text);
    const mode = useApp(state => state.mode);
    const depth = useApp(state => state.depth);
    const submitting = useApp(state => state.submitting);
    const running = useApp(state => Boolean(state.run));
    const isBusy = useApp(state => busy(state));
    const temporary = useApp(state => state.temporary);
    const signedIn = useApp(state => Boolean(state.identity));
    const uploadsLocked = useApp(state => state.parental.enabled && !state.parental.pdfUploads);
    const enterToSend = useApp(state => state.preferences.enterToSend);
    const focusTick = useApp(state => state.focusComposer);
    const feedbackText = useApp(state => state.feedback);
    const message = useRef<HTMLTextAreaElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const [stopping, setStopping] = useState(false);
    useEffect(() => { if (focusTick) message.current?.focus(); }, [focusTick]);
    useEffect(() => { if (!running) setStopping(false); }, [running]);
    // Grow with the text up to the CSS max-height, then scroll.
    useLayoutEffect(() => {
        const field = message.current;
        if (!field) return;
        field.style.height = 'auto';
        field.style.height = field.scrollHeight + 'px';
    }, [text]);
    const choose = (value: Depth) => depthPreference.choose(value);
    const onSubmit = (event: FormEvent) => { event.preventDefault(); submit(); };
    const attachTitle = uploadsLocked ? 'Document uploads are disabled in parental controls.' : 'Attach a PDF, Word, text, Markdown or CSV file';
    return (
        <div className="composer-area">
            <p id="temporary-notice" className="temporary-notice" hidden={!temporary}><Icon name="shield" />Temporary chat · Not saved · Memory off. Ends when you close it or after 30 minutes of inactivity.</p>
            <form id="composer" className="composer" onSubmit={onSubmit}>
                <DraftChips />
                <textarea id="message" ref={message} aria-label="Message Atlas" placeholder="Message Atlas…" rows={1} maxLength={2500}
                    value={text} readOnly={submitting}
                    onChange={event => setState({ text: event.target.value, clientId: null })}
                    onKeyDown={event => {
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && enterToSend) { event.preventDefault(); submit(); }
                    }} />
                <div className="composer-tools">
                    <div className="shortcuts">
                        <button type="button" id="attach" className="tool icon-only" aria-label="Attach file" title={attachTitle} disabled={submitting || uploadsLocked}
                            onClick={() => fileInput.current?.click()}><Icon name="paperclip" /></button>
                        <button type="button" id="open-documents" className="tool icon-only" aria-label="Library" title="Choose documents from your library" hidden={!signedIn || temporary}
                            disabled={submitting || uploadsLocked} onClick={() => setState({ dialog: { type: 'documents' } })}><Icon name="library" /></button>
                        <span className="tools-divider" aria-hidden="true" />
                        {(['jobs', 'marketplace'] as const).map(value => (
                            <button key={value} type="button" className="tool" data-mode={value} aria-pressed={mode === value} disabled={submitting}
                                title={value === 'jobs' ? 'Search job listings' : 'Compare products and offers'}
                                onClick={() => setState({ dialog: { type: 'filters', mode: value } })}>
                                <Icon name={value === 'jobs' ? 'briefcase' : 'shopping'} /><span className="label">{kindName[value]}</span>
                            </button>
                        ))}
                        <fieldset className="depth-picker">
                            <legend className="sr-only">Research depth</legend>
                            {([['quick', 'bolt', 'Quick', 'Quick · Faster model, concise answers, focused research'],
                                ['detailed', 'layers', 'Detailed', 'Detailed · Stronger reasoning, more context, multi-angle research and evidence review']] as const).map(([value, glyph, label, title]) => (
                                <label key={value} title={title}>
                                    <input type="radio" name="research-depth" value={value} checked={depth === value} disabled={submitting}
                                        onChange={() => choose(value)} onClick={() => choose(value)} />
                                    <Icon name={glyph} /><span>{label}</span>
                                </label>
                            ))}
                        </fieldset>
                    </div>
                    <button id="send" className="send" type="submit" aria-label="Send message" title="Send" hidden={running} disabled={isBusy}><Icon name="arrow-up" /></button>
                    <button id="stop" className="send" type="button" aria-label="Stop reply" title="Stop" hidden={!running} disabled={stopping}
                        onClick={() => { setStopping(true); stopRun(); }}><Icon name="stop" /></button>
                </div>
                <input id="file" ref={fileInput} type="file" accept={ACCEPT} hidden onChange={event => {
                    attachFile(event.target.files?.[0]);
                    event.target.value = ''; // The chosen file lives in the draft, so the same file can be picked again.
                }} />
            </form>
            <div id="feedback" className="feedback" role="status" aria-live="polite">{feedbackText}</div>
            <div className="composer-meta">
                <span id="depth-description" aria-live="polite">{depth === 'detailed' ? 'Detailed · Stronger reasoning, more context, and an extra evidence review for research.' : 'Quick · Faster answers and focused research.'}</span>
                <span aria-hidden="true">·</span>
                <span>Atlas can make mistakes. Check sources for important decisions.</span>
            </div>
        </div>
    );
}

export function FiltersDialog({ dialog }: { dialog: Extract<Dialog, { type: 'filters' }> }) {
    const { mode, note } = dialog;
    const previous = getState().mode === mode ? getState().filters : {};
    const apply = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const filters = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]).filter(([, value]) => value.trim()));
        setState({ mode, filters, clientId: null, dialog: null, feedback: '' });
        focusComposer();
    };
    return (
        <Modal id="filters-dialog" title={kindName[mode] + ' filters'} icon={mode === 'jobs' ? 'briefcase' : 'shopping'} closeLabel="Close filters">
            <form id="filters-form" data-mode={mode} onSubmit={apply}>
                <p className="dialog-note">{note || 'Add the details that matter to you.'}</p>
                <div id="filter-fields" className="filter-fields">
                    {controls[mode].map((field, index) => (
                        <label key={field}><Icon name={/location|country/.test(field) ? 'globe' : 'sliders'} />{field}
                            {field === 'work style'
                                ? <select name={field} defaultValue={previous[field] || ''}>{['', 'Remote', 'Hybrid', 'On-site'].map(value => <option key={value} value={value}>{value || 'Any work style'}</option>)}</select>
                                : <input name={field} maxLength={160} placeholder={placeholders[field] || 'Optional'} defaultValue={previous[field] || ''} autoFocus={index === 0} />}
                        </label>
                    ))}
                </div>
                <div className="dialog-actions">
                    <IconButton icon="x" label=" Cancel" onClick={() => setState({ dialog: null })} />
                    <button className="primary" type="submit"><Icon name="check" /> Apply filters</button>
                </div>
            </form>
        </Modal>
    );
}

export function DocumentsDialog() {
    const library = useApp(state => state.libraryDocuments);
    const projects = useApp(state => state.projects);
    const [chosen, setChosen] = useState(() => new Set(getState().documents.map(doc => doc.id)));
    const [status, setStatus] = useState('Loading your documents…');
    const [loaded, setLoaded] = useState(false);
    const upload = useRef<HTMLInputElement>(null);
    useEffect(() => {
        setState({ libraryDocuments: [] });
        loadDocuments().then(() => setStatus(''), error => setStatus(error.message)).finally(() => setLoaded(true));
    }, []);
    const remove = async (doc: LibraryDocument) => {
        if (!window.confirm('Delete "' + doc.title + '" from your library? Answers that cited it keep their saved excerpts.')) return;
        try { await deleteDocument(doc); setChosen(current => { const next = new Set(current); next.delete(doc.id); return next; }); }
        catch (error) { setStatus((error as Error).message); }
    };
    const use = () => {
        const picked = library.filter(doc => chosen.has(doc.id)).map(doc => ({ id: doc.id, title: doc.title }));
        if (picked.length > 3) { setStatus('Choose up to three documents.'); return; }
        setState(current => ({ documents: picked, file: picked.length ? null : current.file, clientId: null, dialog: null }));
        focusComposer();
    };
    const add = async (file?: File) => {
        if (!file) return;
        if (!DOCUMENT_FILE.test(file.name) || file.size > MAX_UPLOAD) { setStatus('Choose a PDF, Word, text, Markdown or CSV file under 5 MB.'); return; }
        setStatus('Reading ' + file.name + '…');
        try {
            const doc = await uploadDocument(file);
            setChosen(new Set(getState().documents.map(item => item.id)));
            setStatus(doc.title + ' was added.');
        } catch (error) { setStatus((error as Error).message); }
    };
    return (
        <Modal id="documents-dialog" title="Your documents" icon="file" closeLabel="Close documents">
            <p className="dialog-note">Choose up to three documents to ask about. Files you attach in signed-in chats are saved here too (up to 25).</p>
            <div id="documents-list" className="documents-list">
                {loaded && !library.length && <p className="dialog-note">No documents yet. Add a PDF, Word, text, Markdown or CSV file.</p>}
                {library.map(doc => {
                    const project = projects.find(item => item.id === doc.projectId);
                    return (
                        <div className="document-row" key={doc.id}>
                            <label>
                                <input type="checkbox" value={doc.id} checked={chosen.has(doc.id)} onChange={event => setChosen(current => {
                                    const next = new Set(current);
                                    if (event.target.checked) next.add(doc.id); else next.delete(doc.id);
                                    return next;
                                })} />
                                <span className="document-info">
                                    <strong>{doc.title}</strong>
                                    <small>{[typeName[doc.type] || doc.type, doc.sections + (doc.type === 'pdf' ? ' page(s)' : ' section(s)'), project?.name].filter(Boolean).join(' · ')}</small>
                                </span>
                            </label>
                            <IconButton icon="trash" className="icon" aria-label={'Delete ' + doc.title} onClick={() => remove(doc)} />
                        </div>
                    );
                })}
            </div>
            <p id="documents-status" className="dialog-note" role="status">{status}</p>
            <div className="dialog-actions">
                <IconButton icon="plus" label=" Add file" id="documents-upload" onClick={() => upload.current?.click()} />
                <IconButton icon="check" label=" Use selected" className="primary" id="documents-use" onClick={use} />
            </div>
            <input id="documents-file" ref={upload} type="file" accept={ACCEPT} hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; add(file); }} />
        </Modal>
    );
}

