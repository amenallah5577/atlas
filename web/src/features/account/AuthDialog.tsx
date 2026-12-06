import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { api } from '../../api/client';
import type { User } from '../../api/types';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { providerMarks } from '../../components/provider-marks';
import { announceAccountChange, applyProfile, authProviders, getProviderState, openAccount, showVerification, subscribeProviders, takeAuthStatus,
    type Provider, type VerificationData } from '../../state/account';
import { feedback, setState, useApp, type Dialog } from '../../state/store';

const failed = (error: unknown) => (error as Error).name === 'AbortError' ? null : (error as Error).message;

export function ProviderMark({ id }: { id: Provider['id'] }) {
    return <svg className="provider-mark" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: providerMarks[id] }} />;
}

function Providers({ linking, user, busy, onStart }: { linking: boolean; user: User | null; busy: boolean; onStart: (id: Provider['id']) => void }) {
    const state = useSyncExternalStore(subscribeProviders, getProviderState, getProviderState);
    const message = state === 'loading' ? 'Checking sign-in options…' : state === 'error' ? 'Other sign-in options are temporarily unavailable.'
        : authProviders.every(item => !item.enabled) ? 'Social sign-in is not configured yet.' : authProviders.some(item => !item.enabled) ? 'More sign-in options are being configured.' : '';
    return (
        <div className="auth-providers" data-auth-providers={linking ? 'link' : 'signin'}>
            <div className="provider-grid">
                {authProviders.map(provider => {
                    const connected = linking && user?.providers?.includes(provider.id);
                    return (
                        <button key={provider.id} type="button" className={'provider-button' + (connected ? ' provider-connected' : '')} data-oauth={provider.id}
                            disabled={busy || !provider.enabled || Boolean(connected)}
                            title={connected ? provider.name + ' is connected to your account' : !provider.enabled ? (state === 'loading' ? 'Checking availability' : 'This sign-in option is not configured yet') : undefined}
                            onClick={() => onStart(provider.id)}>
                            <ProviderMark id={provider.id} />
                            <span>{connected ? provider.name + ' · Connected' : (linking ? 'Connect ' : 'Continue with ') + provider.name}</span>
                            {connected && <Icon name="check" />}
                        </button>
                    );
                })}
            </div>
            {message && <p className="provider-availability">{message}</p>}
        </div>
    );
}

function Field({ label, name, type, autoComplete, ...rest }: { label: string; name: string; type: string; autoComplete: string } & React.ComponentProps<'input'>) {
    return (
        <label className="auth-field">{label}
            <input name={name} type={type} autoComplete={autoComplete} required={name !== 'name'}
                {...(type === 'password' ? { minLength: 12, maxLength: 128 } : { maxLength: name === 'name' ? 80 : 254 })} {...rest} />
        </label>
    );
}

function Verification({ busy, run, status, setStatus }: { busy: boolean; run: (task: () => Promise<void>) => Promise<void>; status: string; setStatus: (text: string) => void }) {
    const verification = useApp(state => state.verification)!;
    const [now, setNow] = useState(Date.now());
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); input.current?.focus(); return () => clearInterval(timer); }, []);
    const seconds = Math.max(0, Math.ceil((verification.resendAt - now) / 1000));
    const confirm = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (busy || !form.reportValidity()) return;
        run(async () => {
            try {
                const result = await api<{ user: User }>('/auth/verification/confirm', { method: 'POST', json: { verificationId: verification.id, code: input.current!.value.trim() } });
                setState({ verification: null, dialog: null });
                applyProfile(result.user);
                announceAccountChange();
                feedback('Email verified. Welcome to Atlas.');
            } catch (error) { const message = failed(error); if (message !== null) { setStatus(message); input.current?.select(); } }
        });
    };
    const resend = () => {
        if (busy || seconds) return;
        run(async () => {
            try {
                const data = await api<{ verification: VerificationData }>('/auth/verification/resend', { method: 'POST', json: { verificationId: verification.id } });
                setState({ verification: { id: data.verification.id, email: data.verification.email, resendAt: Date.now() + data.verification.resendAfter * 1000 } });
                if (input.current) input.current.value = '';
                setStatus('A new code was sent. Use the most recent email.');
                input.current?.focus();
            } catch (error) { const message = failed(error); if (message !== null) setStatus(message); }
        });
    };
    return (
        <>
            <p className="verification-description">{'Enter the six-digit code sent to ' + verification.email + '.'}</p>
            <p className="auth-help">The code expires in 10 minutes. Check your spam folder if it has not arrived.</p>
            <form className="auth-form verification-form" onSubmit={confirm}>
                <Field ref={input} label="Verification code" name="code" type="text" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}"
                    minLength={6} maxLength={6} className="verification-code" />
                <p className="auth-status" role="status">{status}</p>
                <button type="submit" className="primary auth-submit" disabled={busy}><Icon name="shield" />Verify email and continue</button>
                <div className="verification-actions">
                    <button type="button" className="quiet" data-resend-verification="" disabled={busy || seconds > 0} onClick={resend}>{seconds ? 'Resend code in ' + seconds + 's' : 'Resend code'}</button>
                    <button type="button" className="quiet" disabled={busy} onClick={() => { setState({ verification: null }); openAccount('signup'); }}>Use a different email</button>
                </div>
            </form>
        </>
    );
}

export function AuthDialog({ dialog }: { dialog: Extract<Dialog, { type: 'account' }> }) {
    const user = useApp(state => state.user);
    const hasVerification = useApp(state => Boolean(state.verification));
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState(takeAuthStatus);
    const linkPassword = useRef<HTMLInputElement>(null);
    const terms = useRef<HTMLInputElement>(null);
    const mode = user ? 'signed-in' : dialog.mode === 'verify' && !hasVerification ? 'signin' : dialog.mode;
    const signup = mode === 'signup';
    const run = async (task: () => Promise<void>) => { setBusy(true); try { await task(); } finally { setBusy(false); } };
    const title = mode === 'verify' ? 'Verify your email' : user ? 'Your account' : signup ? 'Create your Atlas account' : 'Sign in to Atlas';

    const startOAuth = (providerId: Provider['id']) => {
        if (busy || !authProviders.some(item => item.id === providerId && item.enabled)) return;
        const linking = Boolean(user);
        if (!linking && signup && !terms.current?.reportValidity()) return;
        if (linking && user!.hasPassword !== false && !linkPassword.current?.reportValidity()) return;
        const payload: Record<string, unknown> = { acceptTerms: linking || Boolean(terms.current?.checked), link: linking };
        if (linking && linkPassword.current) payload.currentPassword = linkPassword.current.value;
        setStatus('Opening ' + authProviders.find(item => item.id === providerId)!.name + '…');
        run(async () => {
            try {
                const data = await api<{ url: string }>('/auth/oauth/' + providerId + '/start', { method: 'POST', json: payload });
                const destination = new URL(data.url);
                if (destination.protocol !== 'https:') throw new Error('The sign-in provider returned an invalid address. Please try again.');
                window.location.assign(destination.href);
            } catch (error) { const message = failed(error); if (message !== null) setStatus(message); }
        });
    };

    const submitCredentials = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (busy || !form.reportValidity()) return;
        setStatus('');
        const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
        const payload = signup ? { ...values, acceptTerms: values.acceptTerms === 'on' } : values;
        run(async () => {
            try {
                const data = await api<{ user?: User; verification?: VerificationData }>(signup ? '/auth/register' : '/auth/login', { method: 'POST', json: payload });
                form.reset();
                if (data.verification) { showVerification(data.verification); return; }
                setState({ dialog: null });
                applyProfile(data.user || null);
                announceAccountChange();
            } catch (error) { const message = failed(error); if (message !== null) setStatus(message); }
        });
    };

    const changePassword = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (busy || !form.reportValidity()) return;
        setStatus('');
        run(async () => {
            try {
                await api('/auth/password', { method: 'POST', json: Object.fromEntries(new FormData(form)) });
                form.reset();
                setStatus('Password updated.');
            } catch (error) { const message = failed(error); if (message !== null) setStatus(message); }
        });
    };

    const signOut = () => {
        if (busy) return;
        run(async () => {
            try {
                await api('/auth/logout', { method: 'POST' });
                setState({ dialog: null });
                applyProfile(null);
                announceAccountChange();
            } catch (error) { const message = failed(error); if (message !== null) setStatus(message); }
        });
    };

    return (
        <Modal id="account-dialog" title={title} icon={user ? 'user' : signup ? 'user-plus' : 'login'} closeLabel="Close account dialog">
            {!user && mode !== 'verify' && (
                <div className="auth-switch" aria-label="Account access">
                    {(['signin', 'signup'] as const).map(value => (
                        <button key={value} className="quiet" type="button" data-auth={value} aria-pressed={mode === value} disabled={busy}
                            onClick={() => { setStatus(''); openAccount(value); }}>
                            <Icon name={value === 'signup' ? 'user-plus' : 'login'} />{value === 'signup' ? 'Sign up' : 'Sign in'}
                        </button>
                    ))}
                </div>
            )}
            <div id="account-mount">
                {mode === 'verify' ? <Verification busy={busy} run={run} status={status} setStatus={setStatus} />
                    : user ? (
                        <>
                            <p className="account-email">{user.email}</p>
                            {user.isAdmin && <a className="primary admin-dashboard-link" href="/atlas/admin"><Icon name="shield" />Open admin dashboard</a>}
                            <form className="auth-form oauth-link-form" onSubmit={event => event.preventDefault()}>
                                <h3>Connected sign-in methods</h3>
                                {user.hasPassword !== false
                                    ? <Field ref={linkPassword} label="Confirm password to connect an account" name="currentPassword" type="password" autoComplete="current-password" />
                                    : <p className="auth-help">Connect another provider while you are signed in.</p>}
                                <Providers linking user={user} busy={busy} onStart={startOAuth} />
                            </form>
                            {user.hasPassword !== false && (
                                <form className="auth-form password-form" onSubmit={changePassword}>
                                    <h3>Change password</h3>
                                    <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" />
                                    <Field label="New password" name="newPassword" type="password" autoComplete="new-password" />
                                    <button className="primary" type="submit" disabled={busy}>Update password</button>
                                </form>
                            )}
                            <button type="button" className="quiet signout-button" disabled={busy} onClick={signOut}><Icon name="login" />Sign out</button>
                            <p className="auth-status" role="status">{status}</p>
                        </>
                    ) : (
                        <>
                            {signup && (
                                <label className="terms-choice">
                                    <input ref={terms} type="checkbox" name="acceptTerms" required form="atlas-account-form" />
                                    <span>I agree to the <a href="/atlas/terms" target="_blank" rel="noopener noreferrer">Terms and Conditions</a></span>
                                </label>
                            )}
                            <Providers linking={false} user={null} busy={busy} onStart={startOAuth} />
                            <div className="auth-divider">or use your email</div>
                            <form className="auth-form" id="atlas-account-form" key={mode} onSubmit={submitCredentials}>
                                {signup && <Field label="Name (optional)" name="name" type="text" autoComplete="name" />}
                                <Field label="Email address" name="email" type="email" autoComplete="email" />
                                <Field label="Password" name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} />
                                {signup && <p className="auth-hint">Use 12–128 characters for your password. We’ll email a code to verify your address.</p>}
                                <p className="auth-status" role="status">{status}</p>
                                <button type="submit" className="primary auth-submit" disabled={busy}><Icon name={signup ? 'user-plus' : 'login'} />{signup ? 'Create account' : 'Sign in'}</button>
                            </form>
                        </>
                    )}
            </div>
        </Modal>
    );
}

