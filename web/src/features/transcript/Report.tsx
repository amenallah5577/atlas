import { Fragment, useState } from 'react';
import type { Listing, Message, Reference, Report as ReportData } from '../../api/types';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/Modal';
import { columns, dateLabel, passageLabel } from '../../lib/constants';
import { safeUrl } from '../../lib/safe';
import { ask, submit } from '../../state/actions';
import { feedback, setState } from '../../state/store';
import { answerText } from '../export/export';

/** A short origin label for a source: its host name, or the document type for uploaded files. */
export function sourceDomain(url?: string, type?: string) {
    try { return new URL(url || '').hostname.replace(/^www./, ''); } catch { return type ? type.toUpperCase() : ''; }
}

export function ExternalLink({ text, href }: { text: string; href?: string }) {
    const url = safeUrl(href);
    if (!url) return null;
    return <a href={url} target="_blank" rel="noopener noreferrer"><Icon name="external" />{text}</a>;
}

export function Cite({ report, reference }: { report: ReportData; reference: Reference }) {
    return (
        <button type="button" className="cite" aria-label={'Inspect evidence from source ' + reference.source}
            onClick={() => setState({ dialog: { type: 'evidence', report, reference } })}>{reference.source}</button>
    );
}

export function FieldValue({ report, field }: { report: ReportData; field?: Reference & { text: string } }) {
    return <>{field?.text || 'Not stated'}{field && <Cite report={report} reference={field} />}</>;
}

function Listings({ report }: { report: ReportData }) {
    const [selected, setSelected] = useState<Listing[]>([]);
    const fields = columns[report.kind as 'jobs' | 'marketplace'];
    if (!fields) return null;
    const toggle = (listing: Listing, checked: boolean) => {
        if (checked && selected.length === 3) { feedback('Choose up to three results to compare.'); return; }
        setSelected(checked ? [...selected, listing] : selected.filter(item => item !== listing));
    };
    return (
        <div className="results">
            {report.listings.map((listing, index) => {
                const source = report.sources[listing.source - 1];
                const title = listing.fields[fields[0]];
                return (
                    <article className="result" key={listing.id || index}>
                        <header>
                            <h3>{title?.text}{title && <Cite report={report} reference={title} />}</h3>
                            <label className="compare-checkbox">
                                <input type="checkbox" aria-label={'Compare ' + title?.text} checked={selected.includes(listing)}
                                    onChange={event => toggle(listing, event.target.checked)} />Compare
                            </label>
                        </header>
                        <dl>
                            {fields.slice(1).map(field => [<dt key={field + '-t'}>{field}</dt>, <dd key={field}><FieldValue report={report} field={listing.fields[field]} /></dd>])}
                        </dl>
                        <footer>
                            <ExternalLink text={report.kind === 'jobs' ? 'View vacancy' : 'View offer'} href={source?.url} />
                            <span>{'Retrieved ' + dateLabel(source?.checkedAt) + (source?.snippetOnly ? ' · Snippet only' : '')}</span>
                        </footer>
                    </article>
                );
            })}
            {report.listings.length > 1 && (
                <IconButton icon="columns" label={selected.length ? 'Compare results (' + selected.length + ')' : 'Compare results'} disabled={selected.length < 2}
                    onClick={() => setState({ dialog: { type: 'comparison', report, listings: selected } })} />
            )}
        </div>
    );
}

export function Report({ message, last, idle, archived }: { message: Message; last: boolean; idle: boolean; archived: boolean }) {
    const report = message.report;
    if (!report) return null;
    return (
        <>
            {report.answer?.length ? (
                <p className="answer">
                    {report.answer.map((sentence, index) => (
                        <Fragment key={index}>{sentence.text}{sentence.evidence.map((reference, i) => <Cite key={i} report={report} reference={reference} />)}{' '}</Fragment>
                    ))}
                </p>
            ) : null}
            {(report.calculations || []).map((calculation, index) => (
                <p className="calculation" key={'c' + index}>{calculation.text}{(calculation.inputs || []).map((input, i) => <Cite key={i} report={report} reference={input} />)}</p>
            ))}
            {(report.assessments || []).map((assessment, index) => (
                <p className={'assessment' + (assessment.conflict ? ' conflict' : '')} key={'a' + index}>{(assessment.conflict ? 'Sources disagree: ' : 'Atlas assessment: ') + assessment.text}
                    {assessment.evidence.map((reference, i) => <Cite key={i} report={report} reference={reference} />)}</p>
            ))}
            {report.findings.length > 0 && (
                <ul className="findings">{report.findings.map((finding, index) => <li key={index}>{finding.text}<Cite report={report} reference={finding} /></li>)}</ul>
            )}
            {report.listings.length > 0 && <Listings report={report} />}
            {report.sources.length > 0 && (
                <>
                    <details className="sources">
                        <summary><Icon name="file" />{'Sources · ' + report.sources.length}</summary>
                        <div className="source-list">
                            {report.sources.map((source, index) => {
                                const domain = sourceDomain(source.url, source.type);
                                return (
                                    <button key={index} type="button" className="source-chip" aria-label={'Source ' + (index + 1) + ': ' + source.title}
                                        onClick={() => setState({ dialog: { type: 'evidence', report, reference: { source: index + 1 } } })}>
                                        <span className="source-initial" aria-hidden="true">{index + 1}</span>
                                        <span className="source-text">
                                            <span className="source-title">{source.title}</span>
                                            <span className="source-domain">{[domain, dateLabel(source.publishedAt || source.checkedAt)].filter(Boolean).join(' · ')}</span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </details>
                    <section className="print-sources">
                        <h3>Sources</h3>
                        {report.sources.map((source, index) => (
                            <Fragment key={index}>
                                <p>{'[' + (index + 1) + '] ' + source.title + (source.url ? ' · ' + source.url : '')}</p>
                                {source.passages.map((passage, i) => <blockquote key={i}>{(passageLabel(passage) ? passageLabel(passage) + ' · ' : '') + passage.text}</blockquote>)}
                            </Fragment>
                        ))}
                    </section>
                </>
            )}
            {last && idle && !archived && report.followUps?.length ? (
                <div className="followups" aria-label="Suggested follow-up questions">
                    {report.followUps.map(question => <button type="button" className="followup" key={question} onClick={() => ask(question)}>{question}</button>)}
                </div>
            ) : null}
            {report.verification?.status === 'unverified' && (
                <p className="unverified-note"><Icon name="globe" />Not verified against current sources. Check anything time-sensitive.</p>
            )}
            <div className="answer-tools">
                <IconButton icon="copy" label="Copy" onClick={() => copyAnswer(message)} />
                {idle && ['jobs', 'marketplace', 'research'].includes(report.kind) ? <IconButton icon="refresh" label="Refresh research" onClick={() => submit(message.id)} />
                    : idle && report.kind === 'chat' && message.replyTo ? <IconButton icon="refresh" label="Regenerate" onClick={() => submit(message.id)} /> : null}
            </div>
        </>
    );
}

async function copyAnswer(message: Message) {
    try {
        await navigator.clipboard.writeText(answerText(message));
        feedback('Copied to the clipboard.');
    } catch { feedback('Copying is not available in this browser.'); }
}

export function AnswerMethod({ report }: { report: ReportData }) {
    const reviewed = report.verification?.status === 'reviewed';
    const models = [...new Set((report.usage?.models || []).map(item => item.provider + ' / ' + item.model))];
    return (
        <details className="answer-method">
            <summary>How this was answered <span className="method-tag">{(report.depth === 'detailed' ? 'Detailed' : 'Quick') + (reviewed ? ' · Evidence reviewed' : report.verification?.status === 'partial' ? ' · Review incomplete' : report.verification?.status === 'unverified' ? ' · Not verified' : '')}</span></summary>
            {models.length > 0 && <p>{'Models used: ' + models.join(', ')}</p>}
            <p>{(report.usage?.calls || 0) + ' model call(s)' + (report.sources?.length ? ' · ' + (report.usage?.searches || 0) + ' search(es) · ' + report.sources.length + ' saved source(s)' : '')}</p>
            {report.usage?.gapQuery && <p>{'Looked up a missing detail: ' + report.usage.gapQuery}</p>}
            {report.verification?.note && <p>{report.verification.note}</p>}
            {report.usage?.truncated && <p>The answer reached its length limit. Ask Atlas to continue if needed.</p>}
        </details>
    );
}
