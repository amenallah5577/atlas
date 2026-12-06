import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { parentalDefaults, preferenceDefaults, type AccountData, type User } from '../../api/types';
import { Icon, icons } from '../../components/Icon';
import { getState, setState } from '../../state/store';
import { AccountMenu } from './AccountMenu';
import SettingsDialog from './SettingsDialog';

const user: User = { id: 'u1', name: 'Sam Rivera', email: 'sam@example.test', hasPassword: true };
const account: AccountData = { user, preferences: { ...preferenceDefaults }, parental: { ...parentalDefaults }, sessions: [], storage: {} };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeAll(() => {
    HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    window.matchMedia ||= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
});
afterEach(() => { vi.restoreAllMocks(); setState({ user: null, account: null, dialog: null }); });

test('account menu opens from the keyboard, moves with arrow keys and opens a Settings section', async () => {
    act(() => setState({ user }));
    render(<AccountMenu />);
    const trigger = screen.getByRole('button', { name: 'Account menu for Sam Rivera' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const items = await screen.findAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['Profile', 'Settings', 'Help', 'Sign out']);
    await vi.waitFor(() => expect(items[0]).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(items[3]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(items[0]).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(getState().dialog).toEqual({ type: 'settings', section: 'general' });
});

test('Settings switches sections, filters the nav and saves a preference', async () => {
    const calls: { url: string; method?: string; body?: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        calls.push({ url, method: init?.method, body: init?.body as string });
        if (url.endsWith('/account/preferences')) return json({ preferences: { ...account.preferences, ...JSON.parse(String(init?.body)) } });
        if (url.endsWith('/account')) return json(account);
        return json({});
    });
    act(() => setState({ user, account }));
    render(<SettingsDialog dialog={{ type: 'settings', section: 'general' }} />);
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(dialog).getByRole('heading', { name: 'General' })).toBeInTheDocument();

    await userEvent.type(within(dialog).getByRole('searchbox', { name: 'Search settings' }), 'appear');
    const nav = within(dialog).getByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getAllByRole('button').map(button => button.textContent)).toEqual(['Appearance']);
    await userEvent.click(within(nav).getByRole('button', { name: 'Appearance' }));
    expect(within(nav).getByRole('button', { name: 'Appearance' })).toHaveAttribute('aria-current', 'page');

    await userEvent.click(within(dialog).getByRole('switch', { name: 'Reduce motion' }));
    await vi.waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent('Saved.'));
    const save = calls.find(call => call.url.endsWith('/account/preferences'));
    expect(save).toMatchObject({ method: 'PATCH', body: JSON.stringify({ reducedMotion: true }) });
    expect(getState().account?.preferences.reducedMotion).toBe(true);
    expect(within(dialog).getByRole('switch', { name: 'Reduce motion' })).toBeChecked();
});

test('every icon name renders a Lucide SVG', () => {
    for (const name of Object.keys(icons) as (keyof typeof icons)[]) {
        const { container, unmount } = render(<Icon name={name} />);
        expect(container.querySelector('svg'), name).not.toBeNull();
        unmount();
    }
});
