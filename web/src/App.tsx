import { useEffect, useLayoutEffect } from 'react';
import { Icon } from './components/Icon';
import { IconButton } from './components/Modal';
import { AuthDialog } from './features/account/AuthDialog';
import { Composer, DocumentsDialog, FiltersDialog } from './features/composer/Composer';
import { ActionsDialog, ProjectChip, ProjectDialog, Sidebar } from './features/sidebar/Sidebar';
import { ComparisonDialog, EvidenceDialog, Transcript } from './features/transcript/Transcript';
import { useMobile } from './lib/media';
import { mountSettings, openAccount, toggleTheme } from './state/account';
import { closeTemporaryChat, goHome, newChat, resetDraft, setLibrary, stopRun } from './state/actions';
import { busy, focusComposer, getState, setState, useApp } from './state/store';

const particles = [[8, 18, 9, -2], [20, 38, 12, -7], [86, 17, 11, -4], [94, 42, 10, -8], [5, 60, 13, -3],
    [28, 74, 11, -6], [77, 66, 9, -5], [90, 77, 14, -9], [40, 13, 12, -10], [66, 30, 10, -1]];

function Ambient() {
    return (
        <div className="ambient-background" aria-hidden="true">
            <div className="ambient-glow ambient-glow-teal" />
            <div className="ambient-glow ambient-glow-amber" />
            <div className="ambient-particles">
                {particles.map(([x, y, time, delay], index) => (
                    <span key={index} style={{ '--x': x + '%', '--y': y + '%', '--time': time + 's', '--delay': delay + 's' } as React.CSSProperties} />
                ))}
            </div>
        </div>
    );
}

function Topbar() {
    const mobile = useMobile();
    const open = useApp(state => mobile ? state.mobileLibraryOpen : state.libraryOpen);
    const user = useApp(state => state.user);
    const temporary = useApp(state => state.temporary);
    const isBusy = useApp(state => busy(state));
    const hasChat = useApp(state => Boolean(state.chat));
    const theme = useApp(state => state.preferences.theme && document.documentElement.dataset.theme);
    const label = (open ? 'Hide' : 'Show') + ' conversation history';
    return (
        <header className="topbar">
            <div className="top-left">
                <button className="icon menu" id="open-library" type="button" aria-label={label} title={label} aria-controls="library" aria-expanded={open} onClick={() => setLibrary(!open)}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M9 5v14" /></svg>
                </button>
                <button className="header-atlas-mark logo-home" type="button" aria-label="Atlas home" title="Atlas home" onClick={goHome}><Icon name="echo" /></button>
                <ProjectChip />
            </div>
            <div className="top-actions">
                <button className="quiet temporary-toggle" id="temporary" type="button" aria-pressed={temporary} disabled={isBusy}
                    title={temporary ? 'End temporary chat and return to saved chats' : 'Start a temporary chat'}
                    onClick={() => { if (busy()) return; setState({ temporary: !getState().temporary }); newChat(); }}>
                    <span data-icon="shield" aria-hidden="true"><Icon name="shield" /></span><span>Temporary</span>
                </button>
                <span id="identity">{user ? 'Signed in' : 'Guest'}</span>
                {!user && <>
                    <button className="quiet auth-button" id="signin" type="button" onClick={() => openAccount('signin')}><span data-icon="login" aria-hidden="true"><Icon name="login" /></span> Sign in</button>
                    <button className="primary auth-button" id="signup" type="button" onClick={() => openAccount('signup')}><span data-icon="user-plus" aria-hidden="true"><Icon name="user-plus" /></span> Sign up</button>
                </>}
                {/* The settings panel script owns this button's contents and its account menu. */}
                <button className="quiet account-trigger" id="account" type="button" aria-label="Your account" hidden={!user} />
                {user?.isAdmin && <a id="admin-link" className="quiet admin-link" href="/atlas/admin"><span data-icon="shield" aria-hidden="true"><Icon name="shield" /></span> Admin</a>}
                <button className="icon" id="theme" type="button" aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'}
                    title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
                    <span data-icon={theme === 'dark' ? 'sun' : 'moon'} aria-hidden="true"><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></span>
                </button>
                {hasChat && <IconButton icon="more" className="icon" id="chat-actions" aria-label="Conversation actions" onClick={() => setState({ dialog: { type: 'actions' } })} />}
            </div>
        </header>
    );
}

function Welcome() {
    const visible = useApp(state => !(state.chat?.messages.length || state.run));
    return (
        <section className="welcome" id="welcome" aria-labelledby="welcome-title" hidden={!visible}>
            <button className="welcome-mark logo-home" type="button" aria-label="Atlas home" title="Atlas home" onClick={goHome}><Icon name="echo" /></button>
            <h1 id="welcome-title">What’s on your mind?</h1>
            <p>Ask a question, work through an idea, or find something worth a closer look.</p>
            <div className="examples" aria-label="Example prompts">
                <button type="button" onClick={() => { setState({ text: 'Explain ', clientId: null }); focusComposer(); }}>
                    <span data-icon="sparkles" aria-hidden="true"><Icon name="sparkles" /></span><strong>Explain a topic</strong><small>Make a tricky idea easier to understand</small>
                </button>
                <button type="button" onClick={() => setState({ dialog: { type: 'filters', mode: 'jobs' } })}>
                    <span data-icon="briefcase" aria-hidden="true"><Icon name="briefcase" /></span><strong>Explore jobs</strong><small>Find opportunities that fit your goals</small>
                </button>
                <button type="button" onClick={() => setState({ dialog: { type: 'filters', mode: 'marketplace' } })}>
                    <span data-icon="shopping" aria-hidden="true"><Icon name="shopping" /></span><strong>Compare products</strong><small>Research prices, specs, and trade-offs</small>
                </button>
            </div>
        </section>
    );
}

function Dialogs() {
    const dialog = useApp(state => state.dialog);
    if (!dialog) return null;
    switch (dialog.type) {
        case 'filters': return <FiltersDialog key={dialog.mode + (dialog.note || '')} dialog={dialog} />;
        case 'evidence': return <EvidenceDialog dialog={dialog} />;
        case 'comparison': return <ComparisonDialog dialog={dialog} />;
        case 'actions': return <ActionsDialog />;
        case 'project': return <ProjectDialog dialog={dialog} />;
        case 'documents': return <DocumentsDialog />;
        case 'account': return <AuthDialog dialog={dialog} />;
        default: return null;
    }
}

export function App() {
    const mobile = useMobile();
    const libraryOpen = useApp(state => state.libraryOpen);
    const mobileOpen = useApp(state => mobile && state.mobileLibraryOpen);
    useLayoutEffect(() => {
        document.body.classList.toggle('library-closed', !libraryOpen);
        document.body.classList.toggle('mobile-library-open', mobileOpen);
    }, [libraryOpen, mobileOpen]);
    useEffect(() => { if (!mobile) setState({ mobileLibraryOpen: false }); }, [mobile]);
    useEffect(() => {
        mountSettings().catch(() => { /* Settings stay unavailable; chat keeps working. */ });
        const onKey = (event: KeyboardEvent) => {
            const dialogOpen = Boolean(document.querySelector('dialog[open]'));
            const target = event.target as HTMLElement;
            const typing = /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
            if (event.key === 'Escape' && document.body.classList.contains('mobile-library-open')) setLibrary(false);
            else if (event.key === 'Escape' && getState().run && !dialogOpen) stopRun();
            else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'k' && !dialogOpen) { event.preventDefault(); newChat(); }
            else if (event.key === '/' && !typing && !dialogOpen && !event.ctrlKey && !event.metaKey) { event.preventDefault(); focusComposer(); }
        };
        const onHide = () => {
            if (!getState().chat?.temporary) return;
            closeTemporaryChat();
            setState({ chat: null, run: null, draft: null });
            resetDraft();
        };
        document.addEventListener('keydown', onKey);
        window.addEventListener('pagehide', onHide);
        return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('pagehide', onHide); };
    }, []);
    return (
        <>
            <a className="skip" href="#message">Skip to message</a>
            <Sidebar />
            <button className="backdrop" id="backdrop" type="button" aria-label="Close conversation history" hidden={!mobileOpen} onClick={() => setLibrary(false)} />
            <main inert={mobileOpen}>
                <Ambient />
                <Topbar />
                <div className="viewport" id="viewport">
                    <div className="content">
                        <Welcome />
                        <Transcript />
                    </div>
                </div>
                <Composer />
            </main>
            <Dialogs />
        </>
    );
}
