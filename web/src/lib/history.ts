import type { ChatSummary } from '../api/types';

export interface HistoryGroup { label: string; chats: ChatSummary[] }

/** Splits chats (already newest first) into Today / Previous 7 days / Older, by local calendar day. */
export function groupHistory(chats: ChatSummary[], now = new Date()): HistoryGroup[] {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const week = today - 7 * 86_400_000;
    const groups: HistoryGroup[] = [{ label: 'Today', chats: [] }, { label: 'Previous 7 days', chats: [] }, { label: 'Older', chats: [] }];
    for (const chat of chats) {
        const time = new Date(chat.updatedAt || 0).getTime();
        groups[!Number.isFinite(time) || time < week ? 2 : time < today ? 1 : 0].chats.push(chat);
    }
    return groups.filter(group => group.chats.length);
}
