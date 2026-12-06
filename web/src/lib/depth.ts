export type Depth = 'quick' | 'detailed';
const validDepth = (value: unknown): value is Depth => value === 'quick' || value === 'detailed';

export interface DepthPreference {
    readonly value: Depth;
    readonly revision: number;
    identity(id: string | null | undefined, fallback?: string): void;
    choose(next: string): void;
    default(next: string): void;
    restore(next: string, expectedRevision: number): void;
}

/**
 * Quick/Detailed choice per identity. An explicit choice is saved and beats the account default;
 * a late account default never overrides it, and a restored draft cannot overwrite a newer choice.
 */
export function createDepthPreference({ read, write, onChange }: {
    read(key: string): string | null;
    write(key: string, value: string): void;
    onChange(value: Depth): void;
}): DepthPreference {
    let identity = 'guest', value: Depth = 'quick', chosen = false, revision = 0;
    const key = () => 'atlas-depth:' + identity;
    const emit = () => onChange(value);
    return {
        get value() { return value; },
        get revision() { return revision; },
        identity(id, fallback = 'quick') {
            identity = id || 'guest'; revision++;
            let saved: string | null = null;
            try { saved = read(key()); } catch { /* Storage may be unavailable. */ }
            chosen = validDepth(saved);
            value = validDepth(saved) ? saved : validDepth(fallback) ? fallback : 'quick';
            emit();
        },
        choose(next) {
            if (!validDepth(next)) return;
            if (chosen && value === next) { emit(); return; }
            value = next; chosen = true; revision++;
            try { write(key(), value); } catch { /* Keep the selection for this tab. */ }
            emit();
        },
        default(next) { if (!chosen && validDepth(next)) { value = next; emit(); } },
        restore(next, expectedRevision) { if (expectedRevision === revision && validDepth(next)) { value = next; emit(); } }
    };
}
