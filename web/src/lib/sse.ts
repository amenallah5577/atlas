export interface SseEvent { event: string; data: unknown }

/** Incremental parser for the run event stream: feed text chunks, get complete `event:`/`data:` blocks back. */
export function createSseParser() {
    let buffer = '';
    return (chunk: string): SseEvent[] => {
        buffer += chunk.replace(/\r\n/g, '\n');
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        const events: SseEvent[] = [];
        for (const block of blocks) {
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const raw = /^data: (.*)$/m.exec(block)?.[1];
            if (!event || raw === undefined) continue;
            try { events.push({ event, data: JSON.parse(raw) }); } catch { /* Ignore a malformed block; polling recovers. */ }
        }
        return events;
    };
}
