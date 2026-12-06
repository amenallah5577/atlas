import { Fragment, useState, type ReactNode } from 'react';
import { safeUrl } from './safe';

/*
 * Model text is turned into React elements; it is never parsed as HTML. Rules match the original renderer:
 * 80k character cap, inline nesting depth 4, http(s)/anchor links only (no credentials) opened with noopener,
 * headings shifted down one level, pipe tables, fenced code with a copy button.
 */
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^[\]\n]+\]\([^\s)]+\))/g;

function inline(value: string, depth = 0): ReactNode[] {
    if (depth > 4) return [value];
    const out: ReactNode[] = [];
    let start = 0, key = 0;
    for (const match of value.matchAll(INLINE)) {
        const index = match.index ?? 0;
        if (index > start) out.push(value.slice(start, index));
        const token = match[0];
        if (token.startsWith('`')) out.push(<code key={key++}>{token.slice(1, -1)}</code>);
        else if (token.startsWith('[')) {
            const link = /^\[([^\]]+)\]\((.+)\)$/.exec(token)!;
            const href = safeUrl(link[2], { anchors: true });
            out.push(href ? <a key={key++} href={href} target="_blank" rel="noopener noreferrer">{inline(link[1], depth + 1)}</a> : token);
        } else {
            const strong = token.startsWith('**') || token.startsWith('__');
            const inner = inline(token.slice(strong ? 2 : 1, strong ? -2 : -1), depth + 1);
            out.push(strong ? <strong key={key++}>{inner}</strong> : <em key={key++}>{inner}</em>);
        }
        start = index + token.length;
    }
    if (start < value.length) out.push(value.slice(start));
    return out;
}

export function CopyCode({ code }: { code: string }) {
    const [label, setLabel] = useState('Copy code');
    return (
        <button type="button" className="quiet copy-code" onClick={async () => {
            try { await navigator.clipboard.writeText(code); setLabel('Copied'); } catch { setLabel('Select code to copy'); }
        }}>{label}</button>
    );
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(value => value.trim());
const tableRule = (line?: string) => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line || '');
const LIST = /^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/;

export function parseMarkdown(text: string): ReactNode[] {
    const lines = String(text || '').slice(0, 80_000).replace(/\r\n?/g, '\n').split('\n');
    const blocks: ReactNode[] = [];
    let i = 0, key = 0;
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) { i++; continue; }
        const fence = /^\s*```([\w+-]*)\s*$/.exec(line);
        if (fence) {
            i++;
            const code: string[] = [];
            while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
            if (i < lines.length) i++;
            const source = code.join('\n');
            blocks.push(
                <div className="code-block" key={key++}>
                    <div className="code-heading"><span>{fence[1] || 'Code'}</span><CopyCode code={source} /></div>
                    <pre><code>{source}</code></pre>
                </div>
            );
            continue;
        }
        if (i + 1 < lines.length && line.includes('|') && tableRule(lines[i + 1])) {
            const labels = cells(line);
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
            blocks.push(
                <div className="markdown-table" tabIndex={0} aria-label="Scrollable answer table" key={key++}>
                    <table>
                        <thead><tr>{labels.map((label, index) => <th scope="col" key={index}>{inline(label)}</th>)}</tr></thead>
                        <tbody>{rows.map((row, r) => <tr key={r}>{labels.map((_, index) => <td key={index}>{inline(row[index] || '')}</td>)}</tr>)}</tbody>
                    </table>
                </div>
            );
            continue;
        }
        const heading = /^(#{1,6})\s+(.+)$/.exec(line);
        if (heading) {
            const Tag = ('h' + Math.min(heading[1].length + 1, 6)) as 'h2';
            blocks.push(<Tag key={key++}>{inline(heading[2])}</Tag>);
            i++;
            continue;
        }
        const list = LIST.exec(line);
        if (list) {
            const ordered = Boolean(list[2]);
            const items: string[] = [];
            while (i < lines.length) {
                const item = LIST.exec(lines[i]);
                if (!item || Boolean(item[2]) !== ordered) break;
                items.push(item[3]); i++;
            }
            const children = items.map((item, index) => <li key={index}>{inline(item)}</li>);
            blocks.push(ordered ? <ol key={key++}>{children}</ol> : <ul key={key++}>{children}</ul>);
            continue;
        }
        if (/^>\s?/.test(line)) { blocks.push(<blockquote key={key++}>{inline(line.replace(/^>\s?/, ''))}</blockquote>); i++; continue; }
        const parts: ReactNode[] = [<Fragment key={0}>{inline(line)}</Fragment>];
        i++;
        while (i < lines.length && lines[i].trim() && !/^(?:#{1,6}\s|\s*```|\s*[-+*]\s|\s*\d+\.\s|>)/.test(lines[i]) && !tableRule(lines[i + 1])) {
            parts.push(<br key={'b' + i} />, <Fragment key={'l' + i}>{inline(lines[i++])}</Fragment>);
        }
        blocks.push(<p key={key++}>{parts}</p>);
    }
    return blocks;
}

export function Markdown({ text }: { text: string }) {
    return <>{parseMarkdown(text)}</>;
}
