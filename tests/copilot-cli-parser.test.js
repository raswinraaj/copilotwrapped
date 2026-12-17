import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseCopilotCliText, parseCopilotCliFile } from '../src/parsers/copilot-cli-events.js';
import {
  ev, evLines, cliSession, checkpoint, mkTmp, rmTmp, writeFixture,
  SECRET_PROMPT, SECRET_RESPONSE, SECRET_TOOL_ARG, SECRET_PATH,
} from './fixtures/builders.js';

const ctx = { sessionIdFromPath: null, sourceRoot: 'C:/roots/cli', sourceFile: 'C:/roots/cli/session-state/sess-complete-001/events.jsonl' };

test('complete session: counts, turns, models, tools, usage and extensions', () => {
  const events = cliSession({
    usageRecords: [
      { inputTokens: 100, outputTokens: 40, cacheReadTokens: 300, cacheWriteTokens: 12, reasoningTokens: 7 },
      { inputTokens: 50, outputTokens: 20 },
    ],
  });
  const result = parseCopilotCliText(evLines(events), ctx);
  assert.equal(result.ok, true);
  const s = result.session;
  assert.equal(s.sessionId, 'sess-complete-001');
  assert.equal(s.status, 'ok');
  assert.equal(s.sourceConfidence, 'high');
  assert.equal(s.turns.filter((t) => t.role === 'user').length, 1);
  assert.equal(s.turns.filter((t) => t.role === 'assistant').length, 1);
  assert.deepEqual(s.models, [{ name: 'gpt-5-codex', count: 1 }]);
  assert.equal(s.tools.find((t) => t.name === 'read_file').count, 1);
  assert.equal(s.tools.find((t) => t.name === 'read_file').success, 1);
  assert.deepEqual(s.usage, { input: 150, output: 60, cacheRead: 300, cacheWrite: 12, reasoning: 7, requestCount: 2 });
  assert.equal(s.metricAvailability.input, 'available');
  assert.equal(s.metricAvailability.requestCount, 'available');
  // cacheWrite only present on 1 of 2 usage records: partial, never silently zero.
  assert.equal(s.metricAvailability.cacheWrite, 'partial');
  assert.ok(s.warnings.includes('usage_record_cacheWrite_partial'));
  assert.ok(s.touchedFileExtensions.some((f) => f.extension === '.ts'), 'file edit extension extracted');
  assert.ok(s.touchedFileExtensions.some((f) => f.extension === '.md'));
  assert.ok(s.touchedFileCategories.some((f) => f.category === 'code'));
  assert.ok(!s.warnings.includes('session_without_shutdown'));
  assert.equal(s.privateData.eventCount, events.length);
});

test('missing shutdown marks session partial-with-warning and lowers confidence', () => {
  const result = parseCopilotCliText(evLines(cliSession({ shutdown: false })), ctx);
  assert.equal(result.ok, true);
  const s = result.session;
  assert.ok(s.warnings.includes('session_without_shutdown'));
  assert.equal(s.sourceConfidence, 'medium');
});

test('resumed session counts resumes and later turns inherit the selected model', () => {
  const events = [
    ...cliSession({ sessionId: 'sess-resume-1' }),
    ev('session.resume', { resumeTime: '2026-03-05T15:00:00.000Z', selectedModel: 'claude-sonnet-4.5' }, { timestamp: '2026-03-05T15:00:00.000Z' }),
    ev('user.message', { content: 'continue' }, { timestamp: '2026-03-05T15:00:05.000Z' }),
    ev('assistant.message', { content: 'resumed reply' }, { timestamp: '2026-03-05T15:00:10.000Z' }),
  ];
  const result = parseCopilotCliText(evLines(events), ctx);
  const s = result.session;
  assert.equal(result.ok, true);
  assert.equal(s.privateData.resumedCount, 1);
  assert.ok(s.models.some((m) => m.name === 'claude-sonnet-4.5'), 'post-resume turn inherits selectedModel');
});

test('malformed lines degrade the session, not the run', () => {
  const good = evLines(cliSession()).trimEnd().split('\n');
  const mixed = [...good.slice(0, 2), '{not json', ...good.slice(2)].join('\n') + '\n';
  const result = parseCopilotCliText(mixed, ctx);
  assert.equal(result.ok, true);
  const s = result.session;
  assert.equal(s.status, 'partial');
  assert.ok(s.warnings.includes('malformed_line'));
  assert.ok(s.sessionId, 'session identity survives malformed lines');
});

test('truncated final line (no trailing newline) is reported distinctly', () => {
  const good = evLines(cliSession());
  const truncated = good.slice(0, -1) + '{"type": "session.shut'; // cut mid-line, no newline
  const result = parseCopilotCliText(truncated, ctx);
  assert.equal(result.ok, true);
  assert.ok(result.session.warnings.includes('truncated_final_line'));
});

test('duplicate event ids are skipped, not double counted', () => {
  const events = cliSession({ withTools: false });
  const dupEvent = ev('user.message', { content: 'dup' }, { id: events[0].id, timestamp: '2026-03-05T14:25:00.000Z' });
  const result = parseCopilotCliText(evLines([...events, dupEvent]), ctx);
  const s = result.session;
  assert.ok(s.warnings.includes('duplicate_event_ids'));
  assert.equal(s.status, 'partial');
  assert.equal(s.turns.filter((t) => t.role === 'user').length, 1);
});

test('cumulative checkpoints compute validated monotonic deltas', () => {
  const events = cliSession({
    checkpoints: [
      checkpoint({ input: 100, output: 50 }),
      checkpoint({ input: 250, output: 90 }),
      checkpoint({ input: 400, output: 160 }),
    ],
  });
  const result = parseCopilotCliText(evLines(events), ctx);
  const s = result.session;
  assert.equal(result.ok, true);
  assert.deepEqual(s.usage, { input: 400, output: 160, cacheRead: null, cacheWrite: null, reasoning: null, requestCount: null });
  assert.equal(s.metricAvailability.input, 'available');
  assert.equal(s.metricAvailability.cacheRead, 'unavailable');
  assert.ok(s.warnings.includes('usage_from_cumulative_checkpoints'));
});

test('checkpoint counter reset is detected and marked partial, never fabricated', () => {
  const events = cliSession({
    checkpoints: [
      checkpoint({ input: 500 }),
      checkpoint({ input: 200 }), // reset downwards
      checkpoint({ input: 300 }),
    ],
  });
  const s = parseCopilotCliText(evLines(events), ctx).session;
  // Conservative: pre-reset 500 kept, negative delta skipped, post-reset delta 100 added.
  assert.equal(s.usage.input, 600);
  assert.equal(s.metricAvailability.input, 'partial');
  assert.ok(s.warnings.includes('checkpoint_counter_reset_input'));
});

test('path-derived session id wins on mismatch and raises multiple_session_ids', () => {
  const mismatchCtx = { sessionIdFromPath: 'sess-from-path' };
  const result = parseCopilotCliText(evLines(cliSession({ sessionId: 'sess-in-data' })), mismatchCtx);
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, 'sess-from-path');
  assert.ok(result.session.warnings.includes('multiple_session_ids'));
});

test('changed checkpoint baseline stops delta computation', () => {
  const events = cliSession({
    checkpoints: [
      checkpoint({ input: 500 }, '2026-03-05T14:20:00.000Z'),
      checkpoint({ input: 50 }, '2026-03-05T16:00:00.000Z'), // different session start
    ],
  });
  const s = parseCopilotCliText(evLines(events), ctx).session;
  assert.ok(s.warnings.includes('checkpoint_baseline_changed'));
  assert.equal(s.metricAvailability.input, 'partial');
});

test('usage_record beats checkpoints and model_call_success', () => {
  const events = cliSession({
    usageRecords: [{ inputTokens: 10, outputTokens: 5 }],
    checkpoints: [checkpoint({ input: 9999 })],
  });
  const s = parseCopilotCliText(evLines(events), ctx).session;
  assert.equal(s.usage.input, 10);
  assert.equal(s.usage.output, 5);
  assert.ok(!s.warnings.includes('usage_from_cumulative_checkpoints'));
});

test('duplicate usage records and duplicate tool completions do not double count', () => {
  const events = cliSession({
    usageRecords: [{ apiCallId: 'call-abc', inputTokens: 10, outputTokens: 5 }],
    withTools: true,
  });
  // Same apiCallId on a different line/event id: dedupe must catch it.
  events.push(ev('session.usage_record', { usage: { apiCallId: 'call-abc', inputTokens: 999 } }, { timestamp: '2026-03-05T14:22:00.000Z' }));
  events.push(ev('tool.execution_complete', { toolCallId: 'call-1', success: true }, { timestamp: '2026-03-05T14:22:05.000Z' }));
  const s = parseCopilotCliText(evLines(events), ctx).session;
  assert.equal(s.usage.input, 10);
  assert.equal(s.tools.find((t) => t.name === 'read_file').count, 1);
});

test('subagent events are skipped and counted, never merged into totals', () => {
  const events = [
    ...cliSession({ withTools: false }),
    ev('assistant.message', { content: 'sub', model: 'sub-model' }, { agentId: 'agent-sub-1', timestamp: '2026-03-05T14:21:00.000Z' }),
    ev('subagent.spawn', {}, { agentId: 'agent-sub-1', timestamp: '2026-03-05T14:21:01.000Z' }),
  ];
  const result = parseCopilotCliText(evLines(events), ctx);
  const s = result.session;
  assert.ok(!s.models.some((m) => m.name === 'sub-model'));
  assert.equal(s.privateData.subagentEventsSkipped, 2);
  assert.ok(s.schemaFeatures.eventTypes.includes('subagent.spawn'), 'subagent types kept for schema diagnostics');
});

test('unknown event types are kept for schema diagnostics without crashing', () => {
  const events = [
    ...cliSession({ withTools: false }),
    ev('future.mystery_event', { whatever: true }, { timestamp: '2026-03-05T14:21:30.000Z' }),
  ];
  const result = parseCopilotCliText(evLines(events), ctx);
  assert.equal(result.ok, true);
  assert.ok(result.session.schemaFingerprint, 'schema fingerprint recorded');
  assert.ok(result.session.schemaFeatures.eventTypes.includes('future.mystery_event'));
});

test('missing workspace context downgrades confidence without failing', () => {
  const events = [
    ev('session.start', { sessionId: 'sess-nocwd', startTime: '2026-03-05T14:20:00.000Z' }, { timestamp: '2026-03-05T14:20:00.000Z' }),
    ev('user.message', { content: 'hi' }, { timestamp: '2026-03-05T14:20:05.000Z' }),
    ev('session.shutdown', {}, { timestamp: '2026-03-05T14:21:00.000Z' }),
  ];
  const s = parseCopilotCliText(evLines(events), ctx).session;
  assert.ok(s.warnings.includes('missing_workspace_context'));
  assert.equal(s.sourceConfidence, 'medium');
  assert.equal(s.project.normalizedKey, 'unattributed');
});

test('empty log returns E_EMPTY_LOG; unparseable-only returns E_NO_VALID_EVENTS', () => {
  assert.equal(parseCopilotCliText('\n\n', ctx).error.code, 'E_EMPTY_LOG');
  const junk = parseCopilotCliText('{not json at all\n', ctx);
  assert.equal(junk.ok, false);
  assert.equal(junk.error.code, 'E_NO_VALID_EVENTS');
});

test('file parsing reads from disk, skips oversized lines and reports them', async () => {
  const tmp = mkTmp('cw-cli-file-');
  try {
    const events = cliSession({ withTools: false });
    const bigLine = JSON.stringify(ev('future.big', { blob: 'A'.repeat(5000) }));
    const content = evLines(events.slice(0, 1)) + bigLine + '\n' + evLines(events.slice(1));
    const file = writeFixture(tmp, 'session-state/sess-file-1/events.jsonl', content);
    const result = await parseCopilotCliFile(file, ctx, { maxLineBytes: 1024 });
    assert.equal(result.ok, true);
    assert.ok(result.session.warnings.includes('oversized_lines_skipped'));
    assert.equal(result.session.privateData.eventCount, events.length); // oversized line skipped, all others kept
  } finally {
    rmTmp(tmp);
  }
});

test('BOM at file start does not break the first event', () => {
  const text = '\uFEFF' + evLines(cliSession({ withTools: false }));
  const result = parseCopilotCliText(text, ctx);
  assert.equal(result.ok, true);
  assert.equal(result.session.sessionId, 'sess-complete-001');
});

test('parsed sessions never carry prompts, responses or tool arguments', () => {
  const s = parseCopilotCliText(evLines(cliSession()), ctx).session;
  const serialized = JSON.stringify(s);
  assert.ok(!serialized.includes(SECRET_PROMPT));
  assert.ok(!serialized.includes(SECRET_RESPONSE));
  assert.ok(!serialized.includes(SECRET_TOOL_ARG));
  assert.ok(!serialized.includes('fixture-user'));
});