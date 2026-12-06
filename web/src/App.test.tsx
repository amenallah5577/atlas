import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Chat, Report } from './api/types';
import { App } from './App';
import { submit, watch } from './state/actions';
import { getState, setState } from './state/store';

const report: Report = {
    kind: 'research', depth: 'quick', text: 'Atlas answer', findings: [], listings: [],
    answer: [{ text: 'Rain is likely tomorrow.', evidence: [{ source: 1, passage: 1, quote: 'Rain likely' }] }],
    sources: [{ title: 'Weather office', url: 'https://user:secret@example.com/report', checkedAt: '2026-12-01T00:00:00Z',
        passages: [{ text: 'Rain likely across the region.', page: 2 }] }],
    usage: { calls: 2, searches: 1, models: [{ provider: 'groq', model: 'fast' }], gapQuery: 'regional forecast' },
    verification: { status: 'reviewed' }
};
const chat: Chat = { id: 'c1', title: 'Weather', messages: [
    { id: 'u1', role: 'user', text: 'Will it rain?' },
    { id: 'a1', role: 'assistant', replyTo: 'u1', text: 'Atlas answer', report }
] };

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    window.matchMedia ||= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
});
afterEach(() => { vi.restoreAllMocks(); setState({ chat: null, run: null, draft: null, submitting: false, dialog: null, text: '', feedback: '', view: getState().view + 1 }); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('renders a cited answer, opens its evidence, and never links to a URL with credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json([]));
    render(<App />);
    act(() => setState({ chat }));
    expect(screen.getByText(/Rain is likely tomorrow\./)).toBeInTheDocument();
    expect(screen.getByText('Quick · Evidence reviewed')).toBeInTheDocument();
    expect(screen.getByText('Looked up a missing detail: regional forecast')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Inspect evidence from source 1' }));
    const drawer = screen.getByRole('dialog', { name: 'Source evidence' });
    expect(within(drawer).getByText('Weather office')).toBeInTheDocument();
    expect(within(drawer).getByText('Page 2')).toBeInTheDocument();
    expect(within(drawer).getByText('Rain likely')).toBeInTheDocument();
    expect(within(drawer).queryByRole('link')).toBeNull();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close evidence' }));
    expect(screen.queryByRole('dialog', { name: 'Source evidence' })).toBeNull();
});

test('submits the draft as form data and restores it when the run cannot be followed', async () => {
    const calls: { url: string; body?: BodyInit | null }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        calls.push({ url, body: init?.body });
        if (url.endsWith('/conversations') && init?.method === 'POST') return json({ id: 'c2', title: 'New chat', messages: [] });
        if (url.endsWith('/conversations/c2/messages')) return json({ run: 'r1' });
        if (url.includes('/events')) return new Response('nope', { status: 404 });
        if (url.endsWith('/runs/r1')) return json({ error: 'Gone' }, 500);
        return json([]);
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    act(() => setState({ text: 'Compare two laptops' }));
    await act(() => submit());
    const form = calls.find(call => call.url.endsWith('/messages'))!.body as FormData;
    expect(form.get('text')).toBe('Compare two laptops');
    expect(form.get('mode')).toBe('auto');
    expect(JSON.parse(String(form.get('filters')))).toEqual({});
    expect(getState().text).toBe('');
    expect(screen.getByText('Compare two laptops')).toBeInTheDocument();
    for (let i = 0; i < 4; i++) await act(() => vi.advanceTimersByTimeAsync(900));
    expect(getState().run).toBeNull();
    expect(getState().text).toBe('Compare two laptops');
    expect(getState().feedback).toBe('Gone');
    vi.useRealTimers();
});

test('a stale run never writes into a chat the user has left', async () => {
    let release!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
        if (String(input).includes('/events')) return new Promise<Response>(resolve => { release = resolve; });
        return json({ state: 'completed', report });
    });
    act(() => setState({ chat: { ...chat, messages: [] } }));
    const view = getState().view;
    const pending = watch('r9', view);
    act(() => setState({ view: view + 1, run: null, chat: null }));
    release(new Response('event: done\ndata: {"state":"completed"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
    await pending;
    expect(getState().chat).toBeNull();
});
