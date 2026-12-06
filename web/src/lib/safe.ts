/** http(s) URLs without embedded credentials, or an in-page #anchor when allowed. Everything else is refused. */
export function safeUrl(value: unknown, { anchors = false } = {}): string {
    const text = String(value ?? '');
    if (anchors && /^#[\w-]+$/.test(text)) return text;
    try {
        const url = new URL(text);
        return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
}
