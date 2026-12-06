import { api, explain, resetRequests, type ApiError } from '../api/client';
import { parentalDefaults, preferenceDefaults, type Parental, type Preferences, type User } from '../api/types';
import { iconPaths } from '../components/icon-paths';
import { providerMarks } from '../components/provider-marks';
import { depthPreference } from './depth';
import { closeTemporaryChat, loadHistory, loadProjects, newChat, openChat, showError } from './actions';
import { feedback, getState, setState } from './store';

export interface Provider { id: 'google' | 'github' | 'microsoft'; name: string; enabled: boolean }
export const authProviders: Provider[] = [
    { id: 'google', name: 'Google', enabled: false },
    { id: 'github', name: 'GitHub', enabled: false },
    { id: 'microsoft', name: 'Microsoft', enabled: false }
];
export const oauthErrors: Record<string, string> = {
    cancelled: 'Sign-in was cancelled. You can try again.',
    expired: 'That sign-in request expired. Please try again.',
    provider_failed: 'The sign-in provider could not complete the request. Please try again.',
    email_unavailable: 'This provider did not share a verified email address. Try another sign-in method.',
    email_conflict: 'An account already uses this email. Sign in to that account, then connect this provider from Your account.',
    terms_required: 'Please agree to the Terms and Conditions to create your account.',
    registration_closed: 'New account registration is currently closed.',
    account_unavailable: 'This account is currently unavailable.',
    link_conflict: 'This sign-in method is already connected to another account.',
    link_expired: 'Please sign in again before connecting another sign-in method.',
    unavailable: 'This sign-in option is currently unavailable.'
};

// The settings panel (public/atlas-account.js) is mounted unchanged until the redesign; it expects DOM nodes from these helpers.
interface AtlasAccount { init(hooks: object): void; updateUser(user: User | null): void; open(section?: string): void; close(): void }
declare global { interface Window { AtlasAccount?: AtlasAccount } }
function svg(markup: string, className: string, viewBox = '0 0 24 24', stroke = true) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const attributes: Record<string, string> = stroke ? { viewBox, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }
        : { viewBox, 'aria-hidden': 'true' };
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    node.classList.add(className);
    node.innerHTML = markup; // Constant markup from the icon tables only.
    return node;
}
const domIcon = (name: string) => svg(iconPaths[name] || iconPaths.chat, 'glyph', name === 'echo' ? '0 0 32 32' : '0 0 24 24');
const domProviderIcon = (id: string) => svg(providerMarks[id as Provider['id']], 'provider-mark', '0 0 24 24', false);

export function announceAccountChange() {
    try { localStorage.setItem('atlas-account-change', String(Date.now())); } catch { /* Same-tab sign-in remains available. */ }
}

export function cachedPreferences(identity: string | null): Partial<Preferences> {
    try {
        const saved = JSON.parse(localStorage.getItem('atlas-preferences:' + (identity || 'guest')) || '{}');
        if (!identity && !saved.theme) saved.theme = localStorage.getItem('atlas-theme') || 'system';
        return saved;
    } catch { return {}; }
}
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
let activeUseMs = 0;
export function applyPreferences(values: Partial<Preferences> | undefined) {
    const next: Preferences = { ...preferenceDefaults };
    const choices: Partial<Record<keyof Preferences, unknown[]>> = { defaultDepth: ['quick', 'detailed'], theme: ['system', 'light', 'dark'],
        textSize: ['small', 'medium', 'large'], breakReminderMinutes: [0, 15, 30, 60] };
    for (const key of Object.keys(next) as (keyof Preferences)[]) {
        const value = values?.[key];
        if (choices[key] ? choices[key]!.includes(value) : typeof value === 'boolean') (next as unknown as Record<string, unknown>)[key] = value;
    }
    if (getState().preferences.breakReminderMinutes !== next.breakReminderMinutes) activeUseMs = 0;
    const root = document.documentElement;
    root.dataset.textSize = next.textSize;
    root.dataset.backgroundMotion = String(next.backgroundMotion);
    root.dataset.reducedMotion = String(next.reducedMotion);
    root.dataset.theme = next.theme === 'system' ? (systemDark() ? 'dark' : 'light') : next.theme;
    setState({ preferences: next });
    depthPreference.default(next.defaultDepth);
    try { localStorage.setItem('atlas-preferences:' + (getState().identity || 'guest'), JSON.stringify(next)); } catch { /* Current preferences still apply. */ }
}
export function toggleTheme() {
    const { preferences, identity } = getState();
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    const previous = { ...preferences };
    applyPreferences({ ...preferences, theme });
    if (identity) api<{ preferences: Preferences }>('/account/preferences', { method: 'PATCH', json: { theme } })
        .then(data => applyPreferences(data.preferences)).catch(error => { applyPreferences(previous); showError(error); });
    else { try { localStorage.setItem('atlas-theme', theme); } catch { /* The theme still changes. */ } }
}
export function applyParental(controls: Parental) {
    setState(current => ({ parental: controls, ...(controls.enabled && !controls.pdfUploads && current.file ? { file: null } : {}) }));
}

export function applyProfile(user: User | null) {
    const identity = user?.id || null;
    const changed = identity !== getState().identity;
    if (changed) {
        closeTemporaryChat();
        resetRequests();
        setState({ identity, verification: null, temporary: false, chat: null, parental: { ...parentalDefaults },
            history: [], historyError: '', historyQuery: '', projects: [], projectId: '' });
        depthPreference.identity(identity, cachedPreferences(identity).defaultDepth);
        applyPreferences(cachedPreferences(identity));
        newChat();
        loadHistory();
    }
    setState({ user });
    window.AtlasAccount?.updateUser(user);
    if (changed) {
        loadProjects();
        const dialog = getState().dialog;
        if (dialog?.type === 'account') setState({ dialog: { type: 'account', mode: user ? 'signed-in' : dialog.mode === 'signed-in' ? 'signin' : dialog.mode } });
    }
}

export async function initAccounts() {
    try {
        const profile = await api<{ user: User | null }>('/profile');
        applyProfile(profile.user || null);
    } catch (error) {
        if ((error as Error).name !== 'AbortError') feedback('Account access is temporarily unavailable. Try again shortly.');
    }
}

type ProviderState = 'loading' | 'ready' | 'error';
let providerState: ProviderState = 'loading';
const providerListeners = new Set<() => void>();
export const getProviderState = () => providerState;
export const subscribeProviders = (listener: () => void) => { providerListeners.add(listener); return () => providerListeners.delete(listener); };
export async function initAuthProviders(retry = true): Promise<void> {
    try {
        const data = await api<{ providers?: { id: string; enabled: boolean }[] }>('/auth/providers');
        for (const provider of authProviders) provider.enabled = data.providers?.some(item => item.id === provider.id && item.enabled === true) || false;
        providerState = 'ready';
    } catch (error) {
        if ((error as Error).name === 'AbortError') { if (retry) return initAuthProviders(false); return; }
        providerState = 'error';
    }
    for (const listener of providerListeners) listener();
}

export interface VerificationData { id: string; email: string; resendAfter: number }
export function showVerification(data: VerificationData) {
    setState({ verification: { id: data.id, email: data.email, resendAt: Date.now() + data.resendAfter * 1000 }, dialog: { type: 'account', mode: 'verify' } });
}
/** Status text shown in the account dialog after an OAuth redirect. */
export let pendingAuthStatus = '';
export const takeAuthStatus = () => { const value = pendingAuthStatus; pendingAuthStatus = ''; return value; };
export function openAccount(mode: 'signin' | 'signup' | 'signed-in', status = '') {
    pendingAuthStatus = status;
    const { verification, user } = getState();
    setState({ dialog: { type: 'account', mode: user ? 'signed-in' : verification && mode !== 'signed-in' ? 'verify' : mode } });
}

export async function initializeAccountAccess() {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get('auth');
    const reason = url.searchParams.get('reason') || '';
    if (outcome) {
        url.searchParams.delete('auth');
        url.searchParams.delete('reason');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    await initAccounts();
    initAuthProviders();
    if (!getState().user) {
        try {
            const pending = await api<{ verification?: VerificationData }>('/auth/verification');
            if (pending.verification) showVerification(pending.verification);
        } catch { /* The normal sign-in form remains available if storage is unavailable. */ }
    }
    if (!outcome) return;
    if (outcome === 'success' || outcome === 'linked') {
        if (!getState().user) { openAccount('signin', 'Your sign-in session is unavailable. Please sign in again.'); return; }
        announceAccountChange();
        feedback(outcome === 'linked' ? 'Sign-in method connected to your account.' : 'You are signed in. Welcome to Atlas.');
    } else if (outcome === 'error') {
        const message = oauthErrors[reason] || 'Sign-in could not be completed. Please try again.';
        openAccount(getState().user ? 'signed-in' : reason === 'terms_required' ? 'signup' : 'signin', message);
        feedback(message);
    }
}

let settingsLoaded: Promise<void> | null = null;
/** Loads the classic settings panel once the header's #account trigger exists. */
export function mountSettings() {
    settingsLoaded ||= new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/atlas-account.js?v=react-1';
        script.onload = () => resolve();
        script.onerror = () => { settingsLoaded = null; reject(new Error('Settings could not be loaded.')); };
        document.head.append(script);
    }).then(() => {
        window.AtlasAccount?.init({
            api, icon: domIcon, providerIcon: domProviderIcon, getProviders: () => authProviders,
            profileChanged: (user: User) => { applyProfile(user); announceAccountChange(); },
            preferencesChanged: applyPreferences,
            parentalChanged: applyParental,
            historyChanged: async (options?: { deletedAll?: boolean }) => {
                const { chat } = getState();
                if (options?.deletedAll) newChat();
                else if (chat) {
                    const current = await api('/conversations/' + chat.id).catch(() => null);
                    if (!current) newChat(); else setState({ chat: current });
                }
                await loadHistory();
            },
            openConversation: openChat,
            signedOut: () => { applyProfile(null); announceAccountChange(); },
            feedback
        });
        window.AtlasAccount?.updateUser(getState().user);
    });
    return settingsLoaded;
}

export function startBreakReminder() {
    let lastInteraction = Date.now();
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { lastInteraction = Date.now(); }, { passive: true });
    setInterval(() => {
        const minutes = getState().preferences.breakReminderMinutes;
        if (!minutes || document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - lastInteraction > 120_000) return;
        activeUseMs += 30_000;
        if (activeUseMs >= minutes * 60_000) {
            activeUseMs = 0;
            feedback('You have been using Atlas for ' + minutes + ' minutes. Take a moment for a break when you are ready.');
        }
    }, 30_000);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (getState().preferences.theme === 'system') applyPreferences(getState().preferences); });
    window.addEventListener('storage', event => { if (event.key === 'atlas-account-change') initAccounts(); });
    window.addEventListener('focus', () => { initAccounts(); });
}
export const errorText = (error: unknown) => (error as ApiError)?.name === 'AbortError' ? '' : explain(error) || (error as Error)?.message || '';
