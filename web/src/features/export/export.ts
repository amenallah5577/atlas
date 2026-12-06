import type { Chat, Message } from '../../api/types';
import { dateLabel, passageLabel } from '../../lib/constants';

const marks = (references: { source: number }[] = []) => references.map(reference => '[' + reference.source + ']');

/** Plain-text copy of one answer with its citation markers and source list. */
export function answerText(message: Message) {
    const report = message.report;
    const body = report?.answer?.length
        ? report.answer.map(sentence => sentence.text + ' ' + marks(sentence.evidence).join('')).join(' ')
        : message.text || '';
    const sources = (report?.sources || []).map((source, index) => '[' + (index + 1) + '] ' + source.title + (source.url ? ' ' + source.url : ''));
    return [body, ...(report?.findings || []).map(finding => '- ' + finding.text + ' [' + finding.source + ']'),
        sources.length ? '\nSources:\n' + sources.join('\n') : ''].filter(Boolean).join('\n');
}

export function chatMarkdown(chat: Chat) {
    const lines = ['# ' + chat.title];
    for (const message of chat.messages) {
        lines.push('', '## ' + (message.role === 'user' ? 'You' : 'Atlas'), '', message.text || '');
        const report = message.report;
        if (!report) continue;
        if (report.answer?.length) lines[lines.length - 1] = report.answer.map(sentence => sentence.text + ' ' + marks(sentence.evidence).join('')).join(' ');
        if (report.followUps?.length) lines.push('', 'Suggested follow-ups:', ...report.followUps.map(question => '- ' + question), '');
        for (const calculation of report.calculations || []) lines.push('- Calculation: ' + calculation.text + ' ' + marks(calculation.inputs).join(' '));
        for (const finding of report.findings) lines.push('- ' + finding.text + ' [' + finding.source + ']');
        for (const note of report.assessments || []) {
            lines.push('- ' + (note.conflict ? 'Sources disagree: ' : 'Atlas assessment: ') + note.text + ' ' + marks(note.evidence).join(' '));
        }
        for (const listing of report.listings) {
            lines.push('');
            for (const [label, field] of Object.entries(listing.fields)) lines.push('- ' + label + ': ' + field.text + ' [' + field.source + ']');
        }
        for (const [index, source] of report.sources.entries()) {
            lines.push('', '[' + (index + 1) + '] ' + source.title + ' ' + source.url + ' (retrieved ' + dateLabel(source.checkedAt) + ')');
            for (const passage of source.passages) lines.push('> ' + (passageLabel(passage) ? passageLabel(passage) + ': ' : '') + passage.text);
        }
    }
    return lines.join('\n');
}

export function exportMarkdown(chat: Chat) {
    const url = URL.createObjectURL(new Blob([chatMarkdown(chat)], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'atlas-' + chat.id + '.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printChat() {
    const details = [...document.querySelectorAll<HTMLDetailsElement>('#transcript details')].filter(item => !item.open);
    details.forEach(item => { item.open = true; });
    window.print();
    details.forEach(item => { item.open = false; });
}
