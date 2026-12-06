import { groupHistory } from './history';

test('groups chats into Today, Previous 7 days and Older by local day', () => {
    const now = new Date(2026, 11, 6, 15, 0);
    const at = (days: number, hour = 9) => new Date(2026, 11, 6 - days, hour).toISOString();
    const groups = groupHistory([
        { id: 'a', title: 'This morning', updatedAt: at(0, 1) },
        { id: 'b', title: 'Yesterday', updatedAt: at(1, 23) },
        { id: 'c', title: 'Six days ago', updatedAt: at(6) },
        { id: 'd', title: 'Last month', updatedAt: at(30) },
        { id: 'e', title: 'No date' }
    ], now);
    expect(groups.map(group => [group.label, group.chats.map(chat => chat.id)])).toEqual([
        ['Today', ['a']], ['Previous 7 days', ['b', 'c']], ['Older', ['d', 'e']]
    ]);
    expect(groupHistory([], now)).toEqual([]);
});
