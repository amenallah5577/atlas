import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../api/client';
import type { User } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { announceAccountChange, applyProfile } from '../../state/account';
import { showError } from '../../state/actions';
import { setState, useApp } from '../../state/store';

/** Profile photo, or initials when there is none. Only inline PNG/JPEG data URLs are shown. */
export function Avatar({ user, large = false }: { user: User | null; large?: boolean }) {
    const photo = /^data:image\/(?:png|jpeg);base64,/.test(user?.avatarUrl || '') ? user!.avatarUrl : '';
    const initials = (user?.name || user?.email || 'A').trim().split(/\s+/).map(part => [...part][0]).slice(0, 2).join('').toLocaleUpperCase();
    return <span className={'account-avatar' + (large ? ' large' : '')} aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials}</span>;
}

export async function signOut() {
    try {
        await api('/auth/logout', { method: 'POST' });
        setState({ dialog: null });
        applyProfile(null);
        announceAccountChange();
    } catch (error) { showError(error); }
}

const items: [string, string, IconName][] = [['Profile', 'profile', 'user'], ['Settings', 'general', 'settings'], ['Help', 'help', 'help']];

export function AccountMenu() {
    const user = useApp(state => state.user);
    const [open, setOpen] = useState(false);
    const wrapper = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const rows = () => [...(wrapper.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') || [])];
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => { if (!wrapper.current?.contains(event.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', outside);
        return () => document.removeEventListener('pointerdown', outside);
    }, [open]);
    if (!user) return null;
    const show = (focus: 'first' | 'last') => { setOpen(true); requestAnimationFrame(() => { const list = rows(); (focus === 'first' ? list[0] : list.at(-1))?.focus(); }); };
    const close = (restore = true) => { setOpen(false); if (restore) trigger.current?.focus(); };
    const choose = (section: string) => { setOpen(false); setState({ dialog: { type: 'settings', section } }); };
    const onMenuKey = (event: KeyboardEvent) => {
        const list = rows(), index = list.indexOf(document.activeElement as HTMLButtonElement);
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
            list[next]?.focus();
        } else if (event.key === 'Escape') { event.stopPropagation(); close(); }
        else if (event.key === 'Tab') setOpen(false);
    };
    return (
        <div className="account-menu" ref={wrapper}>
            <button ref={trigger} type="button" className="account-trigger" id="account" aria-haspopup="menu" aria-expanded={open} aria-controls="atlas-account-menu"
                aria-label={'Account menu for ' + (user.name || user.email)}
                onClick={() => open ? close(false) : show('first')}
                onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(event.key === 'ArrowDown' ? 'first' : 'last'); } }}>
                <Avatar user={user} />
            </button>
            {open && (
                <div className="account-popover" id="atlas-account-menu" onKeyDown={onMenuKey}>
                    <div className="account-menu-profile">
                        <Avatar user={user} />
                        <div><strong>{user.name || 'Your account'}</strong><small>{user.email}</small></div>
                    </div>
                    <div className="account-menu-items" role="menu" aria-label="Account">
                        {items.map(([label, section, glyph]) => (
                            <button key={section} type="button" role="menuitem" className="account-menu-item" onClick={() => choose(section)}><Icon name={glyph} />{label}</button>
                        ))}
                        {user.isAdmin && <a role="menuitem" className="account-menu-item" href="/atlas/admin"><Icon name="shield" />Admin dashboard</a>}
                        <span className="account-menu-divider" aria-hidden="true" />
                        <button type="button" role="menuitem" className="account-menu-item" onClick={() => { setOpen(false); signOut(); }}><Icon name="logout" />Sign out</button>
                    </div>
                </div>
            )}
        </div>
    );
}
