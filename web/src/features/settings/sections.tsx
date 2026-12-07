import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { AccountData, ChatSummary, Memory, Parental } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { announceAccountChange, applyParental, applyProfile, authProviders, getProviderState, subscribeProviders } from '../../state/account';
import { openChat } from '../../state/actions';
import { historyChanged, refreshAccount } from '../../state/settings';
import { feedback, setState, useApp } from '../../state/store';
import { ProviderMark } from '../account/AuthDialog';
import { Avatar, signOut } from './AccountMenu';
import { Button, Divider, downloadJson, Field, formatDate, PasswordField, Preference, Row, Title, Toggle, request, useKit } from './kit';

const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;
const submitter = (handler: (form: HTMLFormElement) => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (event.currentTarget.reportValidity()) handler(event.currentTarget);
};

export function General() {
    return <>
        <Title title="General" description="Choose how your conversations work. Changes are saved to your account." />
        <Preference label="Default research depth" description="Used until you choose Quick or Detailed beside the message. Your selection then stays selected on this device." name="defaultDepth" choices={[['quick', 'Quick'], ['detailed', 'Detailed']]} />
        <Preference label="Enter to send" description="Press Shift + Enter for a new line when enabled." name="enterToSend" />
        <Preference label="Follow new replies" description="Automatically scroll as a reply finishes." name="autoScroll" />
    </>;
}

export function Appearance() {
    return <>
        <Title title="Appearance" description="Make Atlas comfortable for you." />
        <Preference label="Theme" description="Follow your device or choose a light or dark appearance." name="theme" choices={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
        <Preference label="Text size" description="Adjust the size of conversation text." name="textSize" choices={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} />
        <Preference label="Animated background" description="Let soft color drift slowly behind your conversations." name="backgroundMotion" />
        <Preference label="Reduce motion" description="Keep transitions and movement to a minimum." name="reducedMotion" />
    </>;
}

export function Notifications() {
    const { status } = useKit();
    const supported = 'Notification' in window && window.isSecureContext;
    const [permission, setPermission] = useState(supported ? Notification.permission : 'unavailable');
    return <>
        <Title title="Notifications" description="Choose when Atlas lets you know that a reply is ready." />
        <Preference label="Reply notifications" description="Show an in-app notice and a browser notification when Atlas is in the background." name="replyNotifications" />
        <Preference label="Show reply preview" description="Include the beginning of your reply in browser notifications." name="notificationPreview" />
        <Row label="Browser permission" description="Your browser asks before allowing notifications. Change blocked permissions in its site settings.">
            <Button disabled={permission !== 'default'} onClick={async () => {
                const granted = await Notification.requestPermission();
                setPermission(granted);
                status(granted === 'granted' ? 'Browser notifications are enabled.' : 'Browser notifications were not enabled.');
            }}>{permission === 'granted' ? 'Permission granted' : permission === 'denied' ? 'Blocked in browser settings' : permission === 'unavailable' ? 'Unavailable in this browser' : 'Allow notifications'}</Button>
        </Row>
        {permission === 'granted' && (
            <Row label="Try a notification" description="Preview a notification without sharing conversation text.">
                <Button icon="bell" onClick={() => {
                    try { new Notification('Atlas notifications are ready', { body: 'Your browser can notify you when a reply is ready.', icon: '/atlas-mark.svg' }); status('Test notification sent.'); }
                    catch { status('Your browser could not display the notification.', true); }
                }}>Send test</Button>
            </Row>
        )}
    </>;
}

async function photoData(file: File) {
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error('Choose a PNG or JPEG photo under 10 MB.');
    const image = await createImageBitmap(file);
    try {
        if (image.width * image.height > 30_000_000) throw new Error('Choose a photo smaller than 30 megapixels.');
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#f4f4f5';
        context.fillRect(0, 0, 256, 256);
        const side = Math.min(image.width, image.height);
        context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
        return canvas.toDataURL('image/jpeg', .86);
    } finally { image.close(); }
}

export function Profile({ data }: { data: AccountData }) {
    const { busy, work, status } = useKit();
    const user = data.user;
    const [pending, setPending] = useState<string | null | undefined>(undefined);
    const [preparing, setPreparing] = useState(false);
    const photo = useRef<HTMLInputElement>(null);
    const preview = pending === undefined ? user : { ...user, avatarUrl: pending || '' };
    return <>
        <Title title="Profile" description="Your name and photo appear in your Atlas account." />
        <div className="settings-profile-banner"><Avatar user={preview} large /><div><strong>{user.name || 'Your profile'}</strong><p>{user.email}</p></div></div>
        <form className="settings-form" aria-label="Update profile" onSubmit={submitter(form => {
            const patch: Record<string, unknown> = { name: String(formValues(form).name).trim() };
            if (pending !== undefined) patch.avatarData = pending;
            work(async () => {
                const result = await request<{ user: AccountData['user'] }>('/account/profile', patch, 'PATCH');
                setState(current => ({ account: current.account ? { ...current.account, user: result.user } : null }));
                applyProfile(result.user);
                announceAccountChange();
                setPending(undefined);
                status('Your profile has been updated.');
            });
        })}>
            <div className="settings-photo-actions">
                <Button icon="camera" disabled={preparing} onClick={() => photo.current?.click()}>Change photo</Button>
                <Button icon="trash" onClick={() => { setPending(null); status('Save your profile to remove the photo.'); }}>Remove photo</Button>
                <input ref={photo} type="file" accept="image/png,image/jpeg" hidden aria-label="Choose profile photo" onChange={async event => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    setPreparing(true);
                    status('Preparing photo…');
                    try { setPending(await photoData(file)); status('Photo ready. Save your profile to apply it.'); }
                    catch (error) { status((error as Error).message || 'That photo could not be read. Choose a PNG or JPEG.', true); }
                    finally { setPreparing(false); }
                }} />
            </div>
            <Field label="Display name" name="name" defaultValue={user.name || ''} required maxLength={80} autoComplete="name" />
            <Field label="Email address" name="email" type="email" value={user.email || ''} readOnly autoComplete="email" />
            <div className="settings-actions"><Button type="submit" variant="primary" icon="check" disabled={busy || preparing}>Save profile</Button></div>
        </form>
    </>;
}

function useProviders() {
    const [, setTick] = useState(0);
    useEffect(() => { const stop = subscribeProviders(() => setTick(tick => tick + 1)); return () => { stop(); }; }, []);
    return { providers: authProviders, state: getProviderState() };
}

export function Security({ data }: { data: AccountData }) {
    const { busy, work, status } = useKit();
    const user = data.user;
    const { providers } = useProviders();
    const linking = useRef<HTMLFormElement>(null);
    const after = async (message: string) => { await refreshAccount(); status(message); };
    return <>
        <Title title="Security and login" description="Manage how you sign in and close sessions you no longer use." />
        {user.hasPassword && <>
            <form className="settings-form" aria-label="Change password" onSubmit={submitter(form => {
                const values = formValues(form);
                if (values.newPassword !== values.confirmPassword) { status('The new passwords do not match.', true); return; }
                work(async () => {
                    await request('/auth/password', { currentPassword: values.currentPassword, newPassword: values.newPassword });
                    form.reset();
                    await after('Password updated. Other sessions have been signed out.');
                });
            })}>
                <h4>Change password</h4>
                <PasswordField />
                <PasswordField label="New password" name="newPassword" minLength={12} />
                <PasswordField label="Confirm new password" name="confirmPassword" minLength={12} />
                <div className="settings-actions"><Button type="submit" variant="primary" icon="shield" disabled={busy}>Update password</Button></div>
            </form>
            <Divider />
        </>}
        <form className="settings-form" aria-label="Connect a sign-in method" ref={linking} onSubmit={event => event.preventDefault()}>
            <h4>Connected sign-in methods</h4>
            {user.hasPassword ? <PasswordField label="Confirm password to connect a provider" />
                : <p className="account-section-description">Sign in again if your session is more than five minutes old before connecting another provider.</p>}
            <div className="settings-security-providers">
                {providers.map(provider => {
                    const connected = user.providers?.includes(provider.id);
                    return (
                        <button key={provider.id} type="button" className="settings-button settings-provider-button" disabled={busy || connected || !provider.enabled}
                            title={!provider.enabled ? 'This sign-in provider has not been configured yet.' : undefined}
                            onClick={() => {
                                const form = linking.current!;
                                if (!form.reportValidity()) return;
                                const body: Record<string, unknown> = { link: true, acceptTerms: true };
                                if (user.hasPassword) body.currentPassword = new FormData(form).get('currentPassword');
                                work(async () => {
                                    const result = await request<{ url: string }>('/auth/oauth/' + provider.id + '/start', body);
                                    const url = new URL(result.url);
                                    if (url.protocol !== 'https:') throw new Error('Invalid sign-in provider address.');
                                    status('Opening ' + provider.name + '…');
                                    location.assign(url.href);
                                });
                            }}>
                            <ProviderMark id={provider.id} />{provider.name + (connected ? ' · Connected' : '')}
                        </button>
                    );
                })}
                {providers.every(item => !item.enabled) && <small>Social sign-in is not configured yet.</small>}
            </div>
        </form>
        <Divider />
        <h4>Active sessions</h4>
        <div className="settings-session-list">
            {data.sessions.map(session => (
                <div className="settings-list-row" key={session.id}>
                    <div className="settings-list-copy">
                        <strong>{session.current ? 'This session' : 'Another signed-in session'}</strong>
                        <small>{'Signed in ' + formatDate(session.createdAt)}</small>
                        <small>{'Expires ' + formatDate(session.expiresAt)}</small>
                    </div>
                    {session.current ? <span className="settings-badge">Current</span>
                        : <Button icon="logout" disabled={busy} onClick={() => work(async () => {
                            await request('/account/sessions/' + session.id, undefined, 'DELETE');
                            await after('Session signed out.');
                        })}>Sign out</Button>}
                </div>
            ))}
        </div>
        <form className="settings-form" aria-label="Sign out other sessions" onSubmit={submitter(form => {
            const payload = formValues(form);
            work(async () => { await request('/account/sessions/revoke-others', payload); form.reset(); await after('Other sessions have been signed out.'); });
        })}>
            <h4>Sign out everywhere else</h4>
            {user.hasPassword ? <PasswordField /> : <p className="account-section-description">For this action, sign in again if your session is more than five minutes old.</p>}
            <div className="settings-actions"><Button type="submit" icon="shield" disabled={busy}>Sign out other sessions</Button></div>
        </form>
    </>;
}

export function Account({ data }: { data: AccountData }) {
    const { busy, work, close } = useKit();
    const user = data.user;
    return <>
        <Title title="Account" description="Your Atlas account details and access." />
        <Row label="Email address" description={user.email}><span className="settings-badge">{user.hasPassword ? 'Email and password' : 'Social sign-in'}</span></Row>
        <Row label="Created" description={formatDate(user.createdAt)}><span className="settings-badge">{user.isAdmin ? 'Owner' : 'Member'}</span></Row>
        <Row label="Sign out" description="Close this session on your current device."><Button icon="logout" onClick={signOut}>Sign out</Button></Row>
        <Divider />
        {user.isAdmin ? <><h4>Owner account</h4><p className="account-section-description">Your owner account is retained so you can administer Atlas.</p></> : (
            <form className="settings-form" aria-label="Delete account" onSubmit={submitter(form => {
                const payload = formValues(form);
                work(async () => {
                    await request('/account', payload, 'DELETE');
                    close();
                    applyProfile(null);
                    announceAccountChange();
                    feedback('Your Atlas account has been deleted.');
                });
            })}>
                <h4>Delete account</h4>
                <p className="account-section-description">This permanently removes your profile and saved conversations. Download your data first if you want a copy.</p>
                <Field label="Type DELETE to confirm" name="confirmation" required pattern="DELETE" autoComplete="off" />
                {user.hasPassword ? <PasswordField /> : <p className="account-section-description">A sign-in within the last five minutes is required.</p>}
                <div className="settings-actions"><Button type="submit" variant="danger" icon="trash" disabled={busy}>Delete my account</Button></div>
            </form>
        )}
    </>;
}

export function Archived() {
    const { busy, work, status, close } = useKit();
    const [chats, setChats] = useState<ChatSummary[] | null>(null);
    const [error, setError] = useState('');
    const [confirming, setConfirming] = useState('');
    const load = () => api<ChatSummary[]>('/conversations?archived=true').then(setChats, failure => {
        if (failure.name !== 'AbortError') { setError(failure.message); status(failure.message, true); }
    });
    useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const changed = async (message: string) => { await historyChanged(); await refreshAccount(); await load(); setConfirming(''); status(message); };
    return <>
        <Title title="Archived chats" description="Archived conversations stay saved until you restore or delete them." />
        <div className="settings-session-list">
            {error ? <p className="account-section-description">{error}</p>
                : !chats ? <p className="account-section-description">Loading archived chats…</p>
                : !chats.length ? <p className="account-section-description">No archived conversations yet.</p>
                : chats.map(chat => (
                    <div className="settings-list-row" key={chat.id}>
                        <div className="settings-list-copy"><strong>{chat.title}</strong><small>{formatDate(chat.updatedAt)}</small></div>
                        <div className="settings-actions">
                            <Button icon="chat" onClick={() => { close(); openChat(chat.id); }}>Open</Button>
                            <Button icon="refresh" disabled={busy} onClick={() => work(async () => {
                                await request('/conversations/' + chat.id, { archived: false }, 'PATCH');
                                await changed('Conversation restored to your history.');
                            })}>Restore</Button>
                            <Button icon="trash" variant="danger" disabled={confirming === chat.id} onClick={() => setConfirming(chat.id)}>Delete</Button>
                        </div>
                        {confirming === chat.id && (
                            <form className="settings-form settings-inline-confirm" onSubmit={submitter(() => work(async () => {
                                await request('/conversations/' + chat.id, undefined, 'DELETE');
                                await changed('Archived conversation deleted.');
                            }))}>
                                <Field label="Type DELETE to delete this chat" name="confirmation" required pattern="DELETE" autoComplete="off" autoFocus />
                                <div className="settings-actions">
                                    <Button type="submit" variant="danger" icon="trash" disabled={busy}>Delete chat</Button>
                                    <Button onClick={() => setConfirming('')}>Cancel</Button>
                                </div>
                            </form>
                        )}
                    </div>
                ))}
        </div>
    </>;
}

export function ParentalControls({ data }: { data: AccountData }) {
    const { busy, work, status } = useKit();
    const controls = data.parental;
    const [enabled, setEnabled] = useState(controls.enabled);
    return <>
        <Title title="Parental controls" description="Protect the browsing and safety controls on this account with a six-digit PIN." />
        <form className="settings-form" aria-label="Update parental controls" key={String(controls.enabled)} onSubmit={submitter(form => {
            const values = formValues(form);
            const body: Record<string, unknown> = { enabled };
            if (enabled) for (const key of ['webResearch', 'pdfUploads', 'contentFilter']) body[key] = values[key] === 'on';
            for (const key of ['pin', 'currentPin', 'newPin', 'currentPassword']) if (values[key]) body[key] = values[key];
            work(async () => {
                const result = await request<{ parental: Parental }>('/account/parental', body);
                setState(current => current.account ? { account: { ...current.account, parental: result.parental } } : {});
                applyParental(result.parental);
                setEnabled(result.parental.enabled);
                status('Parental controls saved.');
            });
        })}>
            <label className="settings-row"><span className="settings-row-copy"><strong>Enable PIN protection</strong></span>
                <Toggle label="Enable PIN protection" name="enabled" checked={enabled} onChange={setEnabled} /></label>
            {controls.enabled
                ? <Field label="Current six-digit PIN" name="currentPin" type="password" required pattern="[0-9]{6}" minLength={6} maxLength={6} inputMode="numeric" autoComplete="off" />
                : <>
                    <Field label="Choose a six-digit PIN" name="pin" type="password" required={enabled} pattern="[0-9]{6}" minLength={6} maxLength={6} inputMode="numeric" autoComplete="off" />
                    {data.user.hasPassword ? <PasswordField label="Confirm account password" required={enabled} />
                        : <p className="account-section-description">To enable PIN protection, use a sign-in from the last five minutes.</p>}
                </>}
            <fieldset className="settings-parental-options">
                <legend>Protected controls</legend>
                {([['webResearch', 'Allow web research', 'Allow fresh searches for research, jobs, and products.'],
                    ['pdfUploads', 'Allow PDF uploads', 'Allow new documents to be uploaded for analysis.'],
                    ['contentFilter', 'Filter explicit-content requests', 'Block recognized explicit sexual or graphic-content requests. This filter can miss some content.']] as const).map(([key, label, description]) => (
                    <label className="settings-row" key={key}>
                        <span className="settings-row-copy"><strong>{label}</strong><small>{description}</small></span>
                        <input type="checkbox" role="switch" className="settings-toggle" name={key} defaultChecked={controls[key]} disabled={!enabled} />
                    </label>
                ))}
            </fieldset>
            {controls.enabled && <Field label="New PIN (optional)" name="newPin" type="password" pattern="[0-9]{6}" minLength={6} maxLength={6} inputMode="numeric" autoComplete="off" disabled={!enabled} />}
            <div className="settings-actions"><Button type="submit" variant="primary" icon="shield" disabled={busy}>Save parental controls</Button></div>
        </form>
    </>;
}

export function Safety({ data }: { data: AccountData }) {
    const { go } = useKit();
    const controls = data.parental;
    const summary = controls.enabled
        ? 'PIN protection is on. Web research: ' + (controls.webResearch ? 'allowed' : 'blocked') + '. PDF uploads: ' + (controls.pdfUploads ? 'allowed' : 'blocked') + '. Explicit-content filter: ' + (controls.contentFilter ? 'on' : 'off') + '.'
        : 'PIN protection is off. You can protect research, PDF uploads, and the explicit-content filter with a parental PIN.';
    return <>
        <Title title="Safety & wellbeing" description="Set a gentle reminder and check your account’s browsing controls." />
        <Preference label="Break reminder" description="A reminder after active use in this tab. It does not interrupt or close your conversation." name="breakReminderMinutes"
            choices={[[0, 'Off'], [15, '15 minutes'], [30, '30 minutes'], [60, '60 minutes']]} />
        <Row label="Browsing and content controls" description={summary}><Button icon="shield" onClick={() => go('parental')}>Manage controls</Button></Row>
    </>;
}

function ExportButton() {
    const { busy, work, status } = useKit();
    return <Button icon="download" disabled={busy} onClick={() => work(async () => {
        downloadJson(await request('/account/export', undefined, 'GET'), 'atlas-account-' + new Date().toISOString().slice(0, 10) + '.json');
        status('Your account export has been downloaded.');
    })}>Download my data</Button>;
}

function DeleteChats() {
    const { busy, work, status } = useKit();
    return (
        <details className="settings-card">
            <summary>Delete all saved chats</summary>
            <form className="settings-form" aria-label="Delete all saved chats" onSubmit={submitter(form => work(async () => {
                const result = await request<{ deleted: number }>('/account/delete-chats', { confirmation: 'DELETE' });
                form.reset();
                await historyChanged({ deletedAll: true });
                await refreshAccount();
                status(result.deleted + ' saved conversation' + (result.deleted === 1 ? '' : 's') + ' deleted.');
            }))}>
                <p className="account-section-description">This permanently removes your active and archived conversations. Download a copy first if you want to keep them.</p>
                <Field label="Type DELETE to confirm" name="confirmation" required pattern="DELETE" autoComplete="off" />
                <div className="settings-actions"><Button type="submit" variant="danger" icon="trash" disabled={busy}>Delete all chats</Button></div>
            </form>
        </details>
    );
}

export function Storage({ data }: { data: AccountData }) {
    const { busy, work, status, go } = useKit();
    const stats = data.storage;
    const bytes = Number(stats.bytes || 0);
    const size = bytes < 1024 ? bytes + ' bytes' : bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return <>
        <Title title="Storage" description="Review the saved conversation data in your account." />
        <div className="settings-stat-grid">
            {([['Saved chats', stats.conversationCount], ['Archived chats', stats.archivedCount], ['Messages', stats.messageCount]] as const).map(([label, value]) => (
                <div className="settings-stat" key={label}><strong>{Number(value || 0).toLocaleString()}</strong><small>{label}</small></div>
            ))}
        </div>
        <Row label="Saved conversation size" description={size + '. Original uploaded files are processed in memory; saved answers may include excerpts.'}>
            <Button icon="refresh" disabled={busy} onClick={() => work(async () => { await refreshAccount(); status('Storage totals updated.'); })}>Refresh storage</Button>
        </Row>
        <Row label="Archived conversations" description="Restore or remove conversations you have put away."><Button icon="archive" onClick={() => go('archived')}>Manage archived chats</Button></Row>
        <Row label="Keep a copy" description="Export your profile, preferences, and saved conversations as JSON."><ExportButton /></Row>
        <DeleteChats />
    </>;
}

function Memories() {
    const { busy, work, status } = useKit();
    const [result, setResult] = useState<{ enabled?: boolean; memories?: Memory[]; suggestions?: { text: string }[] } | null>(null);
    const [error, setError] = useState('');
    const [editing, setEditing] = useState('');
    const load = () => request('/account/memories', undefined, 'GET').then(setResult, failure => { if (failure.name !== 'AbortError') setError(failure.message); });
    useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const memories = result?.memories || [];
    const done = async (message: string) => { setEditing(''); await load(); status(message); };
    const suggestions = (result?.suggestions || []).filter(candidate => !memories.some(memory => memory.text === candidate.text));
    return (
        <section className="memory-controls settings-card">
            <h4>Approved memories</h4>
            <p className="account-section-description">Choose what Atlas remembers between saved conversations. Each new memory needs your approval. Temporary chats do not use or create memories.</p>
            {error ? <p>{error}</p> : !result ? <p className="account-section-description">Loading memories…</p> : <>
                <label className="settings-row">
                    <span className="settings-row-copy"><strong>Use approved memories</strong><small>Starts off. Disabling memory keeps saved memories available for you to edit or delete.</small></span>
                    <Toggle label="Enable approved memory" checked={result.enabled === true} disabled={busy} onChange={wanted => work(async () => {
                        await request('/account/memories', { enabled: wanted }, 'PATCH');
                        await done(wanted ? 'Approved memory enabled.' : 'Memory disabled.');
                    })} />
                </label>
                <p className="account-section-description">{memories.length} of 50 memories saved</p>
                {!memories.length && <p className="account-section-description">No memories saved yet.</p>}
                {memories.map(memory => (
                    <div className="memory-item" key={memory.id}>
                        {editing === memory.id ? (
                            <form className="settings-form" aria-label="Edit approved memory" onSubmit={submitter(form => work(async () => {
                                await request('/account/memories/' + memory.id, { text: formValues(form).text.trim(), approved: true }, 'PATCH');
                                await done('Memory updated.');
                            }))}>
                                <Field label="Memory" name="text" required maxLength={400} defaultValue={memory.text} autoFocus />
                                <div className="settings-actions">
                                    <Button type="submit" variant="primary" icon="check" disabled={busy}>Save approved memory</Button>
                                    <Button onClick={() => setEditing('')}>Cancel</Button>
                                </div>
                            </form>
                        ) : <>
                            <p>{memory.text}</p>
                            <div className="settings-actions">
                                <Button icon="sliders" onClick={() => setEditing(memory.id)}>Edit</Button>
                                <Button icon="trash" variant="danger" disabled={busy} onClick={() => work(async () => {
                                    await request('/account/memories/' + memory.id, undefined, 'DELETE');
                                    await done('Memory deleted.');
                                })}>Delete</Button>
                            </div>
                        </>}
                    </div>
                ))}
                {result.enabled && <>
                    <form className="settings-form memory-add" aria-label="Approve a new memory" onSubmit={submitter(form => work(async () => {
                        await request('/account/memories', { text: formValues(form).text.trim(), approved: true });
                        form.reset();
                        await done('Memory approved and saved.');
                    }))}>
                        <Field label="Add a memory you approve" name="text" required maxLength={400} placeholder="For example: I prefer concise answers." />
                        <p className="account-section-description">Do not save passwords, API keys, or sensitive personal details.</p>
                        <div className="settings-actions"><Button type="submit" variant="primary" icon="check" disabled={busy || memories.length >= 50}>Approve and save memory</Button></div>
                    </form>
                    {suggestions.length > 0 && <>
                        <h4>Suggestions awaiting your approval</h4>
                        {suggestions.map(candidate => (
                            <div className="memory-item" key={candidate.text}>
                                <p>{candidate.text}</p>
                                <Button icon="check" disabled={busy || memories.length >= 50} onClick={() => work(async () => {
                                    await request('/account/memories', { text: candidate.text, approved: true });
                                    await done('Suggested memory approved.');
                                })}>Approve and save</Button>
                            </div>
                        ))}
                    </>}
                </>}
            </>}
        </section>
    );
}

export function DataControls() {
    return <>
        <Title title="Data controls" description="Manage your saved conversations and download a copy of your account data." />
        <Memories />
        <Preference label="Confirm before deleting a chat" description="Ask for confirmation before deleting the currently open chat." name="confirmBeforeDelete" />
        <Row label="Export account data" description="Download your profile, preferences, and active and archived conversations."><ExportButton /></Row>
        <DeleteChats />
        <a className="settings-link" href="/atlas/terms" target="_blank" rel="noopener noreferrer">Terms and Conditions</a>
    </>;
}

const helpCards: [string, string, IconName][] = [
    ['Start a conversation', 'Ask a question, draft something, or explain an idea. You can chat without choosing a tool.', 'chat'],
    ['Find jobs', 'Use Jobs beside the composer or ask naturally, such as “Find remote developer jobs.” Add a role and location when they matter.', 'briefcase'],
    ['Compare products', 'Choose Marketplace or ask about a product. Include your delivery country, budget, and exact requirements for useful comparisons.', 'shopping'],
    ['Ask about a document', 'Attach a PDF, Word, text, Markdown or CSV file under 5 MB, then ask about it. Saved document evidence includes page or section references.', 'paperclip'],
    ['Check the evidence', 'Open a numbered citation to inspect its supporting passage. Compare up to three listed jobs or products.', 'file'],
    ['Keep your conversations', 'Your signed-in chats are saved in history. Use conversation actions to archive, export, print, or delete a chat.', 'archive']
];
export function Help() {
    return <>
        <Title title="Help with Atlas" description="A few ways to get more from your conversations." />
        <div className="settings-help-grid">
            {helpCards.map(([label, description, glyph]) => <article className="settings-card" key={label}><h4><Icon name={glyph} />{label}</h4><p>{description}</p></article>)}
        </div>
        <a className="settings-link" href="/atlas/terms" target="_blank" rel="noopener noreferrer">Read the Terms and Conditions</a>
    </>;
}

export const useAccountData = () => useApp(state => state.account);
