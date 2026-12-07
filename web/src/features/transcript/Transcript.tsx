import { Fragment, memo, useEffect, useLayoutEffect, useState } from 'react';
import type { Message } from '../../api/types';
import { Icon } from '../../components/Icon';
import { IconButton, Modal } from '../../components/Modal';
import { columns, dateLabel, passageLabel } from '../../lib/constants';
import { Markdown } from '../../lib/markdown';
import { busy, feedback, focusComposer, setState, useApp, type Dialog, type Mode } from '../../state/store';
import { AnswerMethod, ExternalLink, FieldValue, Report } from './Report';

const MessageView = memo(function MessageView({ message, last = false, idle = true, archived = false, enter = false }: {
    message: Message; last?: boolean; idle?: boolean; archived?: boolean; enter?: boolean;
}) {
    const user = message.role === 'user';
    return (
        <article className={'turn ' + (user ? 'user' : 'assistant') + (enter ? ' turn-enter' : '')} aria-label={user ? 'Your message' : 'Atlas reply'}>
            {!user && <span className="turn-avatar" aria-hidden="true"><Icon name="echo" /></span>}
            <div className="turn-body">
                {message.text && (user || !message.report?.answer?.length) && (
                    user ? <div className="message-text">{message.text}</div> : <div className="message-text markdown"><Markdown text={message.text} /></div>
                )}
                {message.attachment && <p className="attachment">{'Document · ' + message.attachment}</p>}
                {message.documents?.length ? <p className="attachment">{'Library · ' + message.documents.map(doc => doc.title).join(' · ')}</p> : null}
                {message.filters && Object.keys(message.filters).length > 0 && <p className="attachment">{Object.values(message.filters).join(' · ')}</p>}
                <Report message={message} last={last} idle={idle} archived={archived} />
                {!user && message.report?.depth && <AnswerMethod report={message.report} />}
            </div>
        </article>
    );
});

function Progress() {
    const run = useApp(state => state.run)!;
    const [now, setNow] = useState(Date.now());
    useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
    return (
        <div className="progress" id="progress-stage" role="status">
            <span className="stage">{run.stage || 'Preparing the reply'}</span>
            <span className="source-count">{run.sources ? run.sources + ' sources' : null}</span>
            <span className="elapsed">{run.started ? Math.max(0, Math.floor((now - run.started) / 1000)) + 's' : null}</span>
        </div>
    );
}

function Recovery() {
    const chat = useApp(state => state.chat)!;
    const failed = chat.lastRun!;
    const prompt = chat.messages.find(message => message.id === failed.messageId);
    return (
        <div className="run-recovery" role="status">
            <p>{failed.error || 'This reply did not finish. Your question is retained above.'}</p>
            {prompt && <IconButton icon="refresh" label="Use this question again" onClick={() => {
                setState({ text: prompt.text || '', filters: prompt.filters || {}, mode: (prompt.mode as Mode) || 'auto', clientId: null });
                focusComposer();
                feedback(prompt.attachment ? 'Your question is ready. Reattach the document if the required passages are unavailable.' : 'Your question is ready. Send it when you want Atlas to try again.');
            }} />}
        </div>
    );
}

export function Transcript() {
    const chat = useApp(state => state.chat);
    const run = useApp(state => state.run);
    const idle = useApp(state => !busy(state));
    const replyId = useApp(state => state.replyId);
    const animateSent = useApp(state => state.animateSent);
    const autoScroll = useApp(state => state.preferences.autoScroll);
    const messages = chat?.messages || [];
    const archived = chat?.archived === true;
    useLayoutEffect(() => {
        const viewport = document.getElementById('viewport');
        if (autoScroll && viewport) viewport.scrollTop = viewport.scrollHeight;
    }, [chat?.id, messages.length, run?.id, autoScroll]);
    const pending = run?.userMessage && !messages.some(item => item.id === run.userMessage!.id) ? run.userMessage : null;
    const failed = !run && chat?.lastRun && ['failed', 'interrupted', 'cancelled'].includes(chat.lastRun.state);
    return (
        <section id="transcript" aria-label="Conversation" hidden={!(messages.length || run)}>
            {messages.map((message, index) => (
                <MessageView key={message.id || index} message={message} last={index === messages.length - 1} idle={idle} archived={archived} enter={message.id === replyId} />
            ))}
            {failed && <Recovery />}
            {pending && <MessageView message={pending} enter={animateSent} />}
            {run && <Progress />}
        </section>
    );
}

export function EvidenceDialog({ dialog }: { dialog: Extract<Dialog, { type: 'evidence' }> }) {
    const { report, reference } = dialog;
    const source = report.sources[reference.source - 1];
    if (!source) return null;
    const details = [source.snippetOnly ? 'Search snippet' : '', source.publishedAt ? 'Published ' + (dateLabel(source.publishedAt) || source.publishedAt) : '',
        source.checkedAt ? 'Retrieved ' + dateLabel(source.checkedAt) : ''].filter(Boolean);
    const parts = reference.passage ? [source.passages[reference.passage - 1]].filter(Boolean) : source.passages;
    return (
        <Modal id="evidence-dialog" className="sheet drawer" title="Source evidence" icon="file" closeLabel="Close evidence">
            <div id="evidence-content">
                <h3>{source.title}</h3>
                {details.length > 0 && <p>{details.join(' · ')}</p>}
                {parts.map((passage, index) => (
                    <Fragment key={index}>
                        {passageLabel(passage) && <p>{passageLabel(passage)}</p>}
                        {reference.quote && <><blockquote>{reference.quote}</blockquote><p>Full passage</p></>}
                        <blockquote>{passage.text}</blockquote>
                    </Fragment>
                ))}
                <ExternalLink text="Open original source" href={source.url} />
            </div>
        </Modal>
    );
}

export function ComparisonDialog({ dialog }: { dialog: Extract<Dialog, { type: 'comparison' }> }) {
    const { report, listings } = dialog;
    const fields = columns[report.kind as 'jobs' | 'marketplace'] || [];
    return (
        <Modal id="comparison-dialog" className="sheet comparison" title="Compare results" icon="columns" closeLabel="Close comparison">
            <div id="comparison-content">
                <table>
                    <thead><tr>{['Field', ...listings.map(item => item.fields[fields[0]]?.text)].map((title, index) => <th scope="col" key={index}>{title}</th>)}</tr></thead>
                    <tbody>
                        {fields.slice(1).map(field => (
                            <tr key={field}><th scope="row">{field}</th>{listings.map((item, index) => <td key={index}><FieldValue report={report} field={item.fields[field]} /></td>)}</tr>
                        ))}
                    </tbody>
                </table>
                <div className="compare-stack">
                    {listings.map((item, index) => (
                        <article className="compare-card" key={index}>
                            <h3>{item.fields[fields[0]]?.text}</h3>
                            <dl>{fields.slice(1).map(field => [<dt key={field + '-t'}>{field}</dt>, <dd key={field}><FieldValue report={report} field={item.fields[field]} /></dd>])}</dl>
                        </article>
                    ))}
                </div>
            </div>
        </Modal>
    );
}
