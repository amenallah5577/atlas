import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { AccountData } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { refreshAccount } from '../../state/settings';
import { setState, useApp, type Dialog } from '../../state/store';
import { Kit, makeWork, type SettingsKit } from './kit';
import { Account, Appearance, Archived, DataControls, General, Help, Notifications, ParentalControls, Profile, Safety, Security, Storage } from './sections';

type Section = ComponentType<{ data: AccountData }>;
const sections: [string, string, IconName, Section][] = [
    ['general', 'General', 'settings', General], ['appearance', 'Appearance', 'sun', Appearance], ['notifications', 'Notifications', 'bell', Notifications],
    ['profile', 'Profile', 'user', Profile], ['security', 'Security and login', 'shield', Security], ['account', 'Account', 'user', Account],
    ['archived', 'Archived chats', 'archive', Archived], ['parental', 'Parental controls', 'family', ParentalControls],
    ['safety', 'Safety & wellbeing', 'heart', Safety], ['storage', 'Storage', 'storage', Storage], ['data', 'Data controls', 'sliders', DataControls]
];

export default function SettingsDialog({ dialog }: { dialog: Extract<Dialog, { type: 'settings' }> }) {
    const data = useApp(state => state.account);
    const [section, setSection] = useState(dialog.section && (dialog.section === 'help' || sections.some(([id]) => id === dialog.section)) ? dialog.section : 'general');
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ text: string; error: boolean }>({ text: '', error: false });
    const [loadError, setLoadError] = useState('');
    const panel = useRef<HTMLDivElement>(null);
    const open = useRef(true);
    useEffect(() => () => { open.current = false; }, []);
    useEffect(() => {
        if (section === 'help') return;
        // Always reload when Settings opens, so sessions and storage totals are current.
        refreshAccount().catch(error => { if (error.name !== 'AbortError') { setLoadError('Account settings could not be loaded.'); setMessage({ text: error.message, error: true }); } });
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const kit = useMemo<SettingsKit>(() => {
        const status = (text = '', error = false) => setMessage({ text, error });
        return {
            busy, status,
            work: makeWork(setBusy, status, () => open.current),
            go: next => { setSection(next); setMessage({ text: '', error: false }); if (panel.current) panel.current.scrollTop = 0; },
            close: () => setState({ dialog: null })
        };
    }, [busy]);
    const visible = sections.filter(([, label]) => label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    const Current = section === 'help' ? Help : sections.find(([id]) => id === section)![3];
    const title = section === 'profile' ? 'Your profile' : section === 'help' ? 'Help' : 'Settings';
    return (
        <Modal id="atlas-settings-dialog" className="sheet settings-sheet" title={title} closeLabel="Close settings">
            <Kit.Provider value={kit}>
                <div className="account-settings-layout">
                    <aside className="account-settings-nav">
                        <input className="account-settings-search" type="search" placeholder="Search settings" aria-label="Search settings" value={query} onChange={event => setQuery(event.target.value)} />
                        <nav className="account-nav-list" aria-label="Settings sections">
                            {visible.map(([id, label, glyph]) => (
                                <button key={id} type="button" className="account-nav-item" aria-current={section === id ? 'page' : undefined} onClick={() => kit.go(id)}>
                                    <Icon name={glyph} />{label}
                                </button>
                            ))}
                        </nav>
                        <label className="account-nav-select">
                            <span className="sr-only">Settings section</span>
                            <select value={section} onChange={event => kit.go(event.target.value)}>
                                {sections.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                                <option value="help">Help</option>
                            </select>
                        </label>
                    </aside>
                    <div className="account-settings-content" ref={panel} tabIndex={-1}>
                        <p className={'settings-status' + (message.error ? ' is-error' : '')} role="status" aria-live="polite">{message.text}</p>
                        <div className="account-section-body">
                            {section === 'help' ? <Help />
                                : data ? <Current data={data} />
                                : <p className="account-section-description">{loadError || 'Loading account settings…'}</p>}
                        </div>
                    </div>
                </div>
            </Kit.Provider>
        </Modal>
    );
}
