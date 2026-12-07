import { useSyncExternalStore } from 'react';
import type { AccountData, Chat, ChatSummary, LibraryDocument, Message, Parental, Preferences, Project, Report, Reference, Listing, User } from '../api/types';
import { parentalDefaults, preferenceDefaults } from '../api/types';
import type { Depth } from '../lib/depth';

export type Mode = 'auto' | 'jobs' | 'marketplace';
export interface Draft {
    text: string; mode: Mode; depth: Depth; depthRevision: number; filters: Record<string, string>;
    file: File | null; documents: { id: string; title: string }[]; refresh: string; clientId: string;
}
export interface RunView { id: string; userMessage?: Message; started: number; stage?: string; sources: number }
export type Dialog =
    | { type: 'filters'; mode: 'jobs' | 'marketplace'; note?: string }
    | { type: 'evidence'; report: Report; reference: Reference }
    | { type: 'comparison'; report: Report; listings: Listing[] }
    | { type: 'actions' }
    | { type: 'project'; project?: Project }
    | { type: 'documents' }
    | { type: 'account'; mode: 'signin' | 'signup' | 'verify' | 'signed-in' }
    | { type: 'settings'; section?: string };

export interface AppState {
    view: number;
    identity: string | null;
    user: User | null;
    chat: Chat | null;
    history: ChatSummary[];
    historyError: string;
    historyQuery: string;
    temporary: boolean;
    projects: Project[];
    projectId: string;
    libraryDocuments: LibraryDocument[];
    // Composer draft
    text: string;
    mode: Mode;
    filters: Record<string, string>;
    file: File | null;
    documents: { id: string; title: string }[];
    depth: Depth;
    clientId: string | null;
    // Run
    run: RunView | null;
    submitting: boolean;
    draft: Draft | null;
    replyId?: string;
    animateSent?: boolean;
    // Chrome
    feedback: string;
    preferences: Preferences;
    parental: Parental;
    libraryOpen: boolean;
    mobileLibraryOpen: boolean;
    dialog: Dialog | null;
    verification: { id: string; email: string; resendAt: number } | null;
    /** Settings data from GET /account for the signed-in user. */
    account: AccountData | null;
    focusComposer: number;
}

const storedLibrary = () => { try { return localStorage.getItem('atlas-library-open') !== 'false'; } catch { return true; } };

let state: AppState = {
    view: 0, identity: null, user: null, chat: null, history: [], historyError: '', historyQuery: '', temporary: false,
    projects: [], projectId: '', libraryDocuments: [],
    text: '', mode: 'auto', filters: {}, file: null, documents: [], depth: 'quick', clientId: null,
    run: null, submitting: false, draft: null,
    feedback: '', preferences: { ...preferenceDefaults }, parental: { ...parentalDefaults },
    libraryOpen: storedLibrary(), mobileLibraryOpen: false, dialog: null, verification: null, account: null, focusComposer: 0
};
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<AppState> | ((current: AppState) => Partial<AppState>)) {
    const next = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...next };
    for (const listener of listeners) listener();
}
export function subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); }

/** Select a slice; return primitives or existing references so components re-render only when that slice changes. */
export function useApp<T>(selector: (current: AppState) => T): T {
    return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

export const feedback = (message = '') => setState({ feedback: message });
export const focusComposer = () => setState(current => ({ focusComposer: current.focusComposer + 1 }));
export const busy = (current: AppState = state) => Boolean(current.run || current.submitting);
