import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { Icon } from './components/Icon';
import { IconButton } from './components/Modal';
import { Composer, DocumentsDialog, FiltersDialog } from './features/composer/Composer';
import { ActionsDialog, ProjectChip, ProjectDialog, Sidebar } from './features/sidebar/Sidebar';
import { AccountMenu } from './features/settings/AccountMenu';
import { ComparisonDialog, EvidenceDialog, Transcript } from './features/transcript/Transcript';
import { useMobile } from './lib/media';
import { openAccount, toggleTheme } from './state/account';
import { closeTemporaryChat, goHome, newChat, resetDraft, setLibrary, stopRun } from './state/actions';
import { busy, focusComposer, getState, setState, useApp } from './state/store';

const AuthDialog = lazy(() => import('./features/account/AuthDialog').then(module => ({ default: module.AuthDialog })));
const SettingsDialog = lazy(() => import('./features/settings/SettingsDialog'));

function Ambient() {
    return <div className="ambient" aria-hidden="true"><span className="a1" /><span className="a2" /><span className="a3" /></div>;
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
                    <Icon name="panel" />
                </button>
                <button className="header-atlas-mark logo-home" type="button" aria-label="Atlas home" title="Atlas home" onClick={goHome}><Icon name="echo" /></button>
                <ProjectChip />
            </div>
            <div className="top-actions">
                <button className="quiet temporary-toggle" id="temporary" type="button" aria-pressed={temporary} disabled={isBusy}
                    title={temporary ? 'End temporary chat and return to saved chats' : 'Start a temporary chat'}
                    onClick={() => { if (busy()) return; setState({ temporary: !getState().temporary }); newChat(); }}>
                    <Icon name="shield" /><span className="label">Temporary</span>
                </button>
                <span id="identity" className="sr-only">{user ? 'Signed in' : 'Guest'}</span>
                {hasChat && <IconButton icon="more" className="icon" id="chat-actions" aria-label="Conversation actions" onClick={() => setState({ dialog: { type: 'actions' } })} />}
                <button className="icon" id="theme" type="button" aria-label={'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'}
                    title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggleTheme}>
                    <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
                </button>
                {!user && <>
                    <button className="quiet auth-button" id="signin" type="button" onClick={() => openAccount('signin')}>Sign in</button>
                    <button className="primary auth-button" id="signup" type="button" onClick={() => openAccount('signup')}>Sign up</button>
                </>}
                <AccountMenu />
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
                    <Icon name="sparkles" /><strong>Explain a topic</strong><small>Make a tricky idea easier to understand</small>
                </button>
                <button type="button" onClick={() => setState({ dialog: { type: 'filters', mode: 'jobs' } })}>
                    <Icon name="briefcase" /><strong>Explore jobs</strong><small>Find opportunities that fit your goals</small>
                </button>
                <button type="button" onClick={() => setState({ dialog: { type: 'filters', mode: 'marketplace' } })}>
                    <Icon name="shopping" /><strong>Compare products</strong><small>Research prices, specs, and trade-offs</small>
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
        case 'account': return <Suspense fallback={null}><AuthDialog dialog={dialog} /></Suspense>;
        case 'settings': return <Suspense fallback={null}><SettingsDialog dialog={dialog} /></Suspense>;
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
