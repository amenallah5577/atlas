import { render, screen, fireEvent } from '@testing-library/react';
import { Markdown } from './markdown';
import { safeUrl } from './safe';

test('renders headings, lists, tables, inline formatting and copyable code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { container } = render(<Markdown text={'## Answer\n\n- **One**\n- Two with `code`\n\n| Name | Value |\n| --- | --- |\n| A | 2 |\n\n```js\nconst value = "<safe>";\n```'} />);
    for (const tag of ['h3', 'ul', 'li', 'strong', 'code', 'table', 'th', 'td', 'pre', 'button']) expect(container.querySelector(tag), tag).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await screen.findByRole('button', { name: 'Copied' });
    expect(writeText).toHaveBeenCalledWith('const value = "<safe>";');
});

test('model HTML and unsafe links stay inert text', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)>\n<script>alert(1)</script>\n\n[bad](javascript:alert(1)) [bad](data:text/html,evil) [creds](https://user:pw@example.com) [safe](https://example.com/docs)'} />);
    expect(container.querySelector('img, script, iframe, style')).toBeNull();
    expect(container.textContent).toMatch(/onerror=alert/);
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com/docs');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
});

test('safeUrl allows only credential-free http(s) and optional anchors', () => {
    expect(safeUrl('https://a.example/x')).toBe('https://a.example/x');
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('https://u:p@a.example')).toBe('');
    expect(safeUrl('#notes')).toBe('');
    expect(safeUrl('#notes', { anchors: true })).toBe('#notes');
});
