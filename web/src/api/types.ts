export interface Passage { text: string; page?: number; label?: string; id?: string }
export interface Source {
    title: string; url: string; checkedAt?: string; publishedAt?: string; snippetOnly?: boolean;
    passages: Passage[]; type?: string; documentId?: string; library?: boolean; id?: string;
}
export interface Reference { source: number; passage?: number; quote?: string; text?: string; evidenceId?: string }
export interface Finding extends Reference { text: string }
export interface AnswerSentence { text: string; evidence: Reference[] }
export interface Assessment { text: string; evidence: Reference[]; conflict?: boolean }
export interface Listing { source: number; fields: Record<string, Reference & { text: string }>; id?: string }
export interface Calculation { text: string; inputs?: Reference[] }
export interface Usage {
    searches?: number; pages?: number; calls?: number; tokens?: number; truncated?: boolean; gapQuery?: string;
    models?: { provider: string; model: string; purpose?: string }[];
}
export interface Report {
    kind: string; depth?: 'quick' | 'detailed'; text: string; sources: Source[]; findings: Finding[]; listings: Listing[];
    answer?: AnswerSentence[]; assessments?: Assessment[]; followUps?: string[]; calculation?: Calculation; calculations?: Calculation[];
    usage?: Usage; verification?: { status: string; passes?: number; note?: string }; clarification?: boolean;
}
export interface Message {
    id: string; role: 'user' | 'assistant'; text: string; createdAt?: string;
    filters?: Record<string, string>; depth?: string; mode?: string; attachment?: string; documents?: { id: string; title: string }[];
    replyTo?: string; report?: Report; state?: string;
}
export interface LastRun { id?: string; state: string; messageId?: string; error?: string }
export interface ChatSummary { id: string; title: string; updatedAt?: string; archived?: boolean; projectId?: string | null }
export interface Chat extends ChatSummary { messages: Message[]; temporary?: boolean; run?: string | null; lastRun?: LastRun }
export interface Project { id: string; name: string; instructions: string }
export interface LibraryDocument { id: string; title: string; type: string; sections: number; projectId?: string | null; bytes?: number }
export interface RunStatus {
    id?: string; state: 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'; stage?: string; started?: number;
    userMessage?: Message; report?: Report; error?: string; retryAfter?: number;
}
export interface User {
    id: string; name?: string; email?: string; isAdmin?: boolean; hasPassword?: boolean; avatarUrl?: string;
    providers?: string[]; createdAt?: string;
}
export interface Preferences {
    defaultDepth: 'quick' | 'detailed'; enterToSend: boolean; autoScroll: boolean; theme: 'system' | 'light' | 'dark';
    textSize: 'small' | 'medium' | 'large'; backgroundMotion: boolean; reducedMotion: boolean; replyNotifications: boolean;
    notificationPreview: boolean; breakReminderMinutes: number; confirmBeforeDelete: boolean;
}
export interface Parental { enabled: boolean; webResearch: boolean; pdfUploads: boolean; contentFilter: boolean }
export const preferenceDefaults: Preferences = { defaultDepth: 'quick', enterToSend: true, autoScroll: true, theme: 'system', textSize: 'medium',
    backgroundMotion: true, reducedMotion: false, replyNotifications: false, notificationPreview: false, breakReminderMinutes: 0, confirmBeforeDelete: true };
export const parentalDefaults: Parental = { enabled: false, webResearch: true, pdfUploads: true, contentFilter: false };
export interface AccountSession { id: string; current?: boolean; createdAt?: string; expiresAt?: string }
export interface AccountStorage { conversationCount?: number; archivedCount?: number; messageCount?: number; bytes?: number }
export interface AccountData { user: User; preferences: Preferences; parental: Parental; sessions: AccountSession[]; storage: AccountStorage }
export interface Memory { id: string; text: string }
