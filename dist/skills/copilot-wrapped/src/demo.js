import {
  createSession,
  setProject,
  addTimestamp,
  addModel,
  addTool,
  addFileExtension,
  addWarning,
  markStatus,
  finalizeSession,
} from './normalize.js';
import { createSchemaCollector, emptyUsage, emptyAvailability, USAGE_FIELDS } from './schema.js';
import { aggregateSessions } from './aggregate.js';

const DEMO_GENERATED_AT = '2026-12-16T12:00:00.000Z';

function utcMs(year, month, day, hour, minute) {
  return Date.UTC(year, month - 1, day, hour, minute, 0);
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function buildTurns(startMs, pairs, model, tools, { stepMinutes = 3, userStepMinutes = 1 } = {}) {
  const turns = [];
  let cursor = startMs;
  for (let i = 0; i < pairs; i += 1) {
    turns.push({ timestamp: iso(cursor), role: 'user', category: 'user', model: null, tools: [], usage: null });
    cursor += userStepMinutes * 60000;
    const turnTools = [];
    for (let t = 0; t < 2; t += 1) {
      const tool = tools[(i + t) % tools.length];
      if (tool && !turnTools.includes(tool)) turnTools.push(tool);
    }
    turns.push({
      timestamp: iso(cursor),
      role: 'assistant',
      category: 'assistant',
      model,
      tools: turnTools,
      usage: null,
    });
    cursor += stepMinutes * 60000;
  }
  return turns;
}

function buildDemoSession(spec) {
  const collector = createSchemaCollector();
  collector.addEventType(spec.source === 'copilot-cli' ? 'assistant.turn_start' : 'request');
  const session = createSession({
    source: spec.source,
    sourceRoot: `synthetic-demo/${spec.source}`,
    sourceFile: `synthetic-demo/${spec.source}/${spec.id}.log`,
    format: spec.source === 'copilot-cli' ? 'events.jsonl' : 'json',
    sessionId: `demo-${spec.id}`,
  });
  if (spec.project) setProject(session, { workingDirectory: `synthetic-demo/${spec.project}` });
  else setProject(session, { folderless: true });

  const modelTurnCounts = new Map();
  const toolCalls = new Map();
  for (const tool of spec.tools || []) toolCalls.set(tool, 0);

  for (const turn of spec.turns) {
    const ms = Date.parse(turn.timestamp);
    addTimestamp(session, ms);
    session.turns.push(turn);
    if (turn.role === 'assistant' && turn.model) {
      modelTurnCounts.set(turn.model, (modelTurnCounts.get(turn.model) || 0) + 1);
      for (const tool of turn.tools || []) toolCalls.set(tool, (toolCalls.get(tool) || 0) + 1);
    } else if (turn.role === 'user') {
      // Session-level tool list also reflects tools used in user-driven tool calls.
      for (const tool of turn.tools || []) toolCalls.set(tool, (toolCalls.get(tool) || 0) + 1);
    }
  }
  for (const [model, count] of modelTurnCounts) addModel(session, model, count);
  for (const [tool, count] of toolCalls) {
    if (!count) continue;
    const outcomes = spec.toolOutcomes && spec.toolOutcomes[tool];
    for (let i = 0; i < count; i += 1) {
      if (outcomes && outcomes.length) {
        const outcome = outcomes[i % outcomes.length];
        addTool(session, tool, { newCall: true, ...(typeof outcome === 'boolean' ? { success: outcome } : {}) });
      } else {
        addTool(session, tool, { newCall: true });
      }
    }
  }
  for (const [extension, count] of Object.entries(spec.extensions || {})) {
    for (let i = 0; i < count; i += 1) addFileExtension(session, extension);
  }

  session.usage = emptyUsage();
  session.metricAvailability = emptyAvailability();
  for (const field of USAGE_FIELDS) {
    const value = spec.usage && Number.isFinite(spec.usage[field]) ? spec.usage[field] : null;
    session.usage[field] = value;
    const availability = spec.availability && spec.availability[field];
    if (value === null) session.metricAvailability[field] = 'unavailable';
    else session.metricAvailability[field] = availability || 'available';
  }
  const requestCount = spec.usage && Number.isFinite(spec.usage.requestCount) ? spec.usage.requestCount : null;
  session.usage.requestCount = requestCount;
  session.metricAvailability.requestCount = requestCount === null
    ? 'unavailable'
    : (spec.availability && spec.availability.requestCount) || 'available';
  for (const warning of spec.warnings || []) {
    addWarning(session, warning);
    markStatus(session, 'partial');
  }
  return finalizeSession(session, collector);
}

function makeSpecs() {
  const specs = [];
  const cliProjects = [
    { key: 'demo-workspace', model: 'gpt-5.2', tools: ['shell', 'apply_patch', 'read_file'] },
    { key: 'analytics-kit', model: 'claude-sonnet-4.5', tools: ['shell', 'apply_patch', 'grep'] },
    { key: 'design-system', model: 'gpt-5.2-codex', tools: ['shell', 'read_file', 'apply_patch'] },
    { key: 'docs-site', model: 'claude-sonnet-4.5', tools: ['shell', 'read_file', 'web_fetch'] },
  ];
  const vscodeProjects = [
    { key: 'demo-workspace', model: 'claude-sonnet-4.5', tools: ['copilot_readFile', 'copilot_editFile', 'run_in_terminal'] },
    { key: 'analytics-kit', model: 'gpt-5.2', tools: ['copilot_readFile', 'copilot_editFile', 'copilot_search'] },
    { key: 'design-system', model: 'claude-sonnet-4.5', tools: ['copilot_editFile', 'run_in_terminal'] },
    { key: 'docs-site', model: 'gpt-5.2', tools: ['copilot_readFile', 'copilot_editFile'] },
    { key: null, model: 'claude-sonnet-4.5', tools: ['copilot_readFile', 'copilot_editFile'] },
  ];

  const cliDates = [
    [1, 12, 8, 10, 4, 0],
    [2, 3, 9, 20, 3, 1],
    [3, 14, 8, 5, 3, 0],
    [3, 15, 9, 30, 2, 2],
    [3, 16, 10, 0, 3, 1],
    [3, 17, 8, 40, 2, 3],
    [3, 18, 9, 50, 4, 1],
    [4, 22, 8, 15, 4, 1],
    [6, 9, 10, 0, 3, 2],
    [7, 4, 8, 10, 3, 0],
    [8, 19, 9, 25, 5, 0],
    [9, 30, 8, 0, 6, 3],
  ];
  cliDates.forEach(([month, day, hour, minute, pairs, projectIndex], index) => {
    const project = cliProjects[projectIndex];
    const startMs = utcMs(2026, month, day, hour, minute);
    const tools = project.tools;
    specs.push({
      id: `cli-${index + 1}`,
      source: 'copilot-cli',
      project: project.key,
      turns: buildTurns(startMs, pairs, project.model, tools, { stepMinutes: index === 11 ? 8 : 2 + (index % 3) }),
      tools,
      toolOutcomes: { shell: [true, true, true, false], apply_patch: [true], read_file: [true] },
      extensions: index % 2 === 0 ? { '.ts': pairs, '.md': 1 } : { '.js': pairs, '.json': 1 },
      usage: {
        input: 1800 * pairs + 400 * (index % 4),
        output: 420 * pairs + 90 * (index % 3),
        cacheRead: 900 * pairs,
        cacheWrite: 160 * pairs,
        reasoning: 60 * pairs,
        requestCount: pairs,
      },
    });
  });

  const vscodeDates = [
    [1, 20, 8, 45, 4, 0],
    [2, 14, 10, 10, 3, 1],
    [3, 14, 9, 30, 2, 2],
    [5, 8, 8, 5, 4, 2],
    [8, 19, 9, 40, 3, 3],
    [10, 12, 8, 15, 3, 4],
    [11, 5, 9, 30, 5, 0],
    [12, 2, 8, 20, 3, 2],
  ];
  vscodeDates.forEach(([month, day, hour, minute, pairs, projectIndex], index) => {
    const project = vscodeProjects[projectIndex];
    const startMs = utcMs(2026, month, day, hour, minute);
    const tools = project.tools;
    const isPartialInput = index === 0 || index === 6;
    specs.push({
      id: `vscode-${index + 1}`,
      source: 'vscode',
      project: project.key,
      turns: buildTurns(startMs, pairs + 1, project.model, tools, { stepMinutes: 3, userStepMinutes: 2 }),
      tools,
      toolOutcomes: { copilot_editFile: [true, true, true, false], run_in_terminal: [true] },
      extensions: index % 2 === 0 ? { '.tsx': pairs, '.css': 1 } : { '.ts': pairs, '.md': 1 },
      usage: {
        input: 1400 * pairs + 300,
        output: 380 * pairs + 70,
        cacheRead: 600 * pairs,
        cacheWrite: 110 * pairs,
        reasoning: 50 * pairs,
        requestCount: pairs + 1,
      },
      availability: isPartialInput ? { input: 'partial' } : undefined,
      warnings: isPartialInput ? ['input_tokens_partial_semantics'] : [],
    });
  });
  return specs;
}

export function createDemoSessions() {
  return makeSpecs().map(buildDemoSession);
}

export function createDemoAggregate(options = {}) {
  const sessions = createDemoSessions();
  return aggregateSessions(sessions, {
    year: 2026,
    all: false,
    source: 'all',
    name: typeof options.name === 'string' && options.name.trim() ? options.name.trim() : 'Demo Explorer',
    generatedAt: options.generatedAt || DEMO_GENERATED_AT,
    synthetic: true,
  });
}
