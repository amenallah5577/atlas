import { createDepthPreference } from './depth';

const store = () => {
    const storage = new Map<string, string>();
    return { storage, read: (key: string) => storage.get(key) ?? null, write: (key: string, value: string) => { storage.set(key, value); } };
};

test('a selected mode survives late account defaults and reloads', () => {
    const { read, write } = store(), shown: string[] = [];
    const depth = createDepthPreference({ read, write, onChange: value => shown.push(value) });
    depth.identity('member', 'detailed'); depth.choose('quick'); depth.default('detailed');
    expect(depth.value).toBe('quick');
    const reload = createDepthPreference({ read, write, onChange: () => {} });
    reload.identity('member', 'detailed');
    expect(reload.value).toBe('quick');
    reload.choose('detailed'); reload.default('quick');
    expect(reload.value).toBe('detailed');
    expect(shown.at(-1)).toBe('quick');
});

test('preferences are per account and a failed draft cannot overwrite a newer choice', () => {
    const { read, write } = store();
    const depth = createDepthPreference({ read, write, onChange: () => {} });
    depth.identity('first'); depth.choose('detailed');
    const revision = depth.revision;
    depth.choose('quick'); depth.restore('detailed', revision);
    expect(depth.value).toBe('quick');
    depth.identity('second'); expect(depth.value).toBe('quick');
    depth.choose('detailed'); depth.identity('first'); expect(depth.value).toBe('quick');
    depth.choose('invalid'); expect(depth.value).toBe('quick');
});

test('works without storage and re-choosing the current option keeps the revision', () => {
    const broken = createDepthPreference({ read: () => { throw Error(); }, write: () => { throw Error(); }, onChange: () => {} });
    broken.identity('member', 'quick'); broken.choose('detailed'); broken.default('quick');
    expect(broken.value).toBe('detailed');
    const { storage, read, write } = store();
    const depth = createDepthPreference({ read, write, onChange: () => {} });
    depth.identity('member', 'quick'); depth.choose('quick');
    const revision = depth.revision;
    depth.choose('quick'); depth.default('detailed');
    expect(depth.value).toBe('quick');
    expect(depth.revision).toBe(revision);
    expect(storage.get('atlas-depth:member')).toBe('quick');
});
