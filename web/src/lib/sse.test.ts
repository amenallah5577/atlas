import { createSseParser } from './sse';

test('parses run events split across chunks and ignores malformed blocks', () => {
    const parse = createSseParser();
    expect(parse('event: snapshot\ndata: {"stage":"Searching"')).toEqual([]);
    expect(parse('}\n\nevent: stage\ndata: "Reading sources"\n\n')).toEqual([
        { event: 'snapshot', data: { stage: 'Searching' } },
        { event: 'stage', data: 'Reading sources' }
    ]);
    expect(parse('event: sources\r\ndata: 4\r\n\r\nevent: broken\ndata: {nope\n\n: keep-alive\n\n')).toEqual([{ event: 'sources', data: 4 }]);
    expect(parse('event: done\ndata: {"state":"completed"}\n\n')).toEqual([{ event: 'done', data: { state: 'completed' } }]);
});
