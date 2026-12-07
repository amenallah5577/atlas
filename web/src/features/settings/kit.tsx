import { createContext, useContext, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { Preferences } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { applyPreferences } from '../../state/account';
import { accountGeneration } from '../../state/settings';
import { feedback, getState, setState } from '../../state/store';

export interface SettingsKit {
    busy: boolean;
    status: (message?: string, error?: boolean) => void;
    /** Runs one save: shows "Saving…", reports errors in the panel, and ignores results that arrive after the account changed. */
    work: <T>(task: () => Promise<T>) => Promise<T | undefined>;
    go: (section: string) => void;
    close: () => void;
}
export const Kit = createContext<SettingsKit>(null!);
export const useKit = () => useContext(Kit);

/** JSON request that fails with AbortError when the signed-in account changed meanwhile. */
export async function request<T = any>(path: string, body?: unknown, method = 'POST'): Promise<T> {
    const version = accountGeneration();
    const result = await api<T>(path, { method, ...(body !== undefined ? { json: body } : {}) });
    if (version !== accountGeneration()) throw new DOMException('Account changed', 'AbortError');
    return result;
}

export function makeWork(setBusy: (busy: boolean) => void, status: SettingsKit['status'], isOpen: () => boolean): SettingsKit['work'] {
    return async task => {
        const identity = getState().user?.id;
        setBusy(true);
        status('Saving…');
        try {
            const result = await task();
            if (getState().user?.id !== identity) return undefined;
            return result;
        } catch (error) {
            if ((error as Error).name !== 'AbortError' && getState().user?.id === identity) {
                status((error as Error).message, true);
                if (!isOpen()) feedback((error as Error).message);
            }
            return undefined;
        } finally { setBusy(false); }
    };
}

export const formatDate = (value?: string) => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not available';

export function Title({ title, description }: { title: string; description: string }) {
    return <header className="settings-section-head"><h3 className="account-section-title">{title}</h3><p className="account-section-description">{description}</p></header>;
}
export function Row({ label, description, children }: { label: string; description?: ReactNode; children?: ReactNode }) {
    return (
        <div className="settings-row">
            <div className="settings-row-copy"><strong>{label}</strong>{description && <small>{description}</small>}</div>
            {children}
        </div>
    );
}
export function Button({ icon, children, variant = '', ...rest }: { icon?: IconName; variant?: '' | 'primary' | 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return <button type="button" className={'settings-button' + (variant ? ' ' + variant : '')} {...rest}>{icon && <Icon name={icon} />}{children}</button>;
}
export function Field({ label, ...input }: { label: string } & React.ComponentProps<'input'>) {
    return <label className="settings-field"><span>{label}</span><input {...input} /></label>;
}
export function PasswordField({ label = 'Current password', name = 'currentPassword', required = true, minLength }: { label?: string; name?: string; required?: boolean; minLength?: number }) {
    return <Field label={label} name={name} type="password" required={required} maxLength={128} minLength={minLength} autoComplete={name === 'newPassword' || name === 'confirmPassword' ? 'new-password' : 'current-password'} />;
}
export function Divider() { return <hr className="settings-divider" />; }

export function Toggle({ label, checked, onChange, disabled, name }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; name?: string }) {
    return <input type="checkbox" role="switch" className="settings-toggle" name={name} aria-label={label} checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />;
}

/** One preference control. It reads from the saved account data, so a failed save simply leaves the old value showing. */
export function Preference({ label, description, name, choices }: { label: string; description: string; name: keyof Preferences; choices?: [string | number, string][] }) {
    const { busy, work, status } = useKit();
    const value = getState().account?.preferences[name];
    const save = (next: unknown) => work(async () => {
        const result = await request<{ preferences: Preferences }>('/account/preferences', { [name]: next }, 'PATCH');
        setState(current => current.account ? { account: { ...current.account, preferences: result.preferences } } : {});
        applyPreferences(result.preferences);
        status('Saved.');
    });
    return (
        <Row label={label} description={description}>
            {choices ? (
                <select className="settings-select" name={name} aria-label={label} value={String(value)} disabled={busy}
                    onChange={event => save(name === 'breakReminderMinutes' ? Number(event.target.value) : event.target.value)}>
                    {choices.map(([option, text]) => <option key={option} value={String(option)}>{text}</option>)}
                </select>
            ) : <Toggle label={label} name={name} checked={Boolean(value)} disabled={busy} onChange={save} />}
        </Row>
    );
}

export function downloadJson(data: unknown, name: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
