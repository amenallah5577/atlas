import { api } from '../api/client';
import type { AccountData } from '../api/types';
import { applyParental, applyPreferences } from './account';
import { loadHistory, newChat } from './actions';
import { feedback, getState, setState } from './store';

// Bumped whenever the signed-in identity changes, so late account responses are discarded.
let generation = 0;
export const accountGeneration = () => generation;

/** Loads the settings data for the signed-in user and applies its preferences and parental controls. */
export async function refreshAccount(): Promise<AccountData | null> {
    const user = getState().user;
    if (!user) return null;
    const version = generation;
    const result = await api<AccountData>('/account');
    if (version !== generation || result.user.id !== getState().user?.id) return null;
    setState({ account: result, user: result.user });
    applyPreferences(result.preferences);
    applyParental(result.parental);
    return result;
}

export function resetAccount(signedIn: boolean) {
    generation++;
    setState({ account: null });
    if (!signedIn) return;
    const version = generation;
    refreshAccount().catch(error => {
        if (version === generation && (error as Error).name !== 'AbortError') feedback('Account settings could not be loaded. Open Settings to try again.');
    });
}

/** Keeps the open chat and history in step after archive, restore or bulk deletion from Settings. */
export async function historyChanged(options?: { deletedAll?: boolean }) {
    const { chat } = getState();
    if (options?.deletedAll) newChat();
    else if (chat) {
        const current = await api('/conversations/' + chat.id).catch(() => null);
        if (!current) newChat(); else setState({ chat: current });
    }
    await loadHistory();
}
