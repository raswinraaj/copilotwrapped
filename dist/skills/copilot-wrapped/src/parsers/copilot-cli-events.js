import { forEachLine, stripBom } from '../io.js';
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
} from '../normalize.js';
import {
  createSchemaCollector,
  toMs,
  finiteNonNegative,
  extensionFromCandidate,
  extractUriCandidate,
} from '../schema.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanName(value, max = 120) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

function createPerCallUsageTracker() {
  const values = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  const counts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  return {
    callCount: 0,
    add(valuesObj) {
      this.callCount += 1;
      for (const field of Object.keys(values)) {
        const v = finiteNonNegative(valuesObj[field]);
        if (v !== null) {
          counts[field] += 1;
          values[field] += v;
        }
      }
    },
    numericFieldCount() {
      let count = 0;
      for (const field of Object.keys(values)) if (counts[field] > 0) count += 1;
      return count;
    },
    finish(usage, availability, session, label) {
      for (const field of Object.keys(values)) {
        if (counts[field] === 0) {
          usage[field] = null;
          availability[field] = 'unavailable';
        } else {
          usage[field] = values[field];
          availability[field] = counts[field] === this.callCount ? 'available' : 'partial';
          if (availability[field] === 'partial') addWarning(session, `${label}_${field}_partial`);
        }
      }
      if (this.callCount > 0) {
        usage.requestCount = this.callCount;
        availability.requestCount = 'available';
      }
    },
  };
}

const CHECKPOINT_FIELDS = {
  input: 'input',
  output: 'output',
  cacheRead: 'cache_read',
  cacheWrite: 'cache_write',
  reasoning: 'reasoning',
};

function createCheckpointUsageTracker() {
  const values = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  const numericCounts = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  const last = { input: null, output: null, cacheRead: null, cacheWrite: null, reasoning: null };
  const resetSeen = { input: false, output: false, cacheRead: false, cacheWrite: false, reasoning: false };
  let checkpointCount = 0;
  let baselineStart = null;
  let baselineChanged = false;
  return {
    get checkpointCount() { return checkpointCount; },
    add(snapshot) {
      if (!isPlainObject(snapshot)) return false;
      checkpointCount += 1;
      const details = isPlainObject(snapshot.tokenDetails) ? snapshot.tokenDetails : null;
      const start = snapshot.sessionStartTime ?? snapshot.startTime ?? null;
      const startKey = typeof start === 'string' || typeof start === 'number' ? String(start) : null;
      if (startKey !== null) {
        if (baselineStart === null) baselineStart = startKey;
        else if (startKey !== baselineStart) baselineChanged = true;
      }
      for (const [field, key] of Object.entries(CHECKPOINT_FIELDS)) {
        const entry = details && isPlainObject(details[key]) ? details[key] : null;
        const val = entry ? finiteNonNegative(entry.tokenCount) : null;
        if (val === null) continue;
        numericCounts[field] += 1;
        if (last[field] === null) {
          values[field] += val;
          last[field] = val;
        } else if (baselineChanged) {
          // A changed session start means the cumulative counter restarted or
          // became ambiguous; do not manufacture a delta.
          last[field] = val;
          resetSeen[field] = true;
        } else if (val < last[field]) {
          resetSeen[field] = true;
          last[field] = val;
        } else {
          values[field] += val - last[field];
          last[field] = val;
        }
      }
      return true;
    },
    finish(usage, availability, session) {
      if (checkpointCount === 0) return;
      if (baselineChanged) addWarning(session, 'checkpoint_baseline_changed');
      for (const field of Object.keys(values)) {
        if (numericCounts[field] === 0) {
          usage[field] = null;
          availability[field] = 'unavailable';
          continue;
        }
        usage[field] = values[field];
        const partial = resetSeen[field] || numericCounts[field] < checkpointCount || baselineChanged;
        availability[field] = partial ? 'partial' : 'available';
        if (resetSeen[field]) addWarning(session, `checkpoint_counter_reset_${field}`);
        else if (numericCounts[field] < checkpointCount) addWarning(session, `checkpoint_${field}_partial`);
      }
    },
  };
}

function toolRequestName(request) {
  if (!isPlainObject(request)) return null;
  return cleanName(request.name) || cleanName(request.toolName) || cleanName(request.function?.name) || cleanName(request.tool?.name);
}

function extractFileEditsFromComplete(data, session) {
  if (!Array.isArray(data.fileEdits)) return;
  for (const item of data.fileEdits.slice(0, 500)) {
    const candidate = extractUriCandidate(item);
    const ext = extensionFromCandidate(candidate);
    if (ext) addFileExtension(session, ext);
  }
}

function addModifiedFilesFromShutdown(data, session) {
  const list = data?.codeChanges?.filesModified;
  if (!Array.isArray(list)) return;
  for (const item of list.slice(0, 1000)) {
    const candidate = extractUriCandidate(item);
    const ext = extensionFromCandidate(candidate);
    if (ext) addFileExtension(session, ext);
  }
}

function createEngine(ctx) {
  const collector = ctx.collector || createSchemaCollector();
  const session = createSession({
    source: 'copilot-cli',
    sourceRoot: ctx.sourceRoot,
    sourceRootKey: ctx.sourceRootKey,
    sourceFile: ctx.sourceFile,
    format: 'events.jsonl',
    sessionId: cleanName(ctx.sessionIdFromPath, 160),
  });
  const engine = {
    collector,
    session,
    seenEventIds: new Set(),
    seenUsageKeys: new Set(),
    seenModelCallKeys: new Set(),
    seenToolStarts: new Map(),
    turnsByKey: new Map(),
    assistantTurns: [],
    openAssistantTurnKey: null,
    anonCounter: 0,
    currentModel: null,
    projectFromContext: false,
    branchSet: false,
    validEvents: 0,
    usageRecordCount: 0,
    modelCallSuccessCount: 0,
    checkpointTracker: createCheckpointUsageTracker(),
    usageRecordTracker: createPerCallUsageTracker(),
    modelCallTracker: createPerCallUsageTracker(),
    hasShutdown: false,
    resumedCount: 0,
    detectionWarnings: new Set(),
  };
  return engine;
}

function warn(engine, warning, options = {}) {
  addWarning(engine.session, warning);
  if (options.partial !== false) {
    markStatus(engine.session, 'partial');
    engine.detectionWarnings.add(warning);
  }
}

function maybeSetProject(engine, data) {
  if (!isPlainObject(data)) return;
  const context = isPlainObject(data.context) ? data.context : null;
  const cwd = cleanName(context?.cwd, 1000) || cleanName(data.cwd, 1000) || cleanName(data.workingDirectory, 1000);
  if (cwd && !engine.projectFromContext) {
    setProject(engine.session, { workingDirectory: cwd, attributionConfidence: 'high' });
    engine.projectFromContext = true;
  }
  if (!engine.branchSet) {
    const branch = cleanName(context?.branch, 200) || cleanName(data.branch, 200) || cleanName(data.gitBranch, 200);
    if (branch) {
      engine.session.privateData.branch = branch;
      engine.branchSet = true;
    }
  }
}

function assistantKeyFromData(data, fallbackPrefix = 'gen') {
  return cleanName(data?.turnId, 160) || cleanName(data?.interactionId, 160) || null;
}

function getOrCreateAssistantTurn(engine, key, ts, model) {
  let turn = engine.turnsByKey.get(key);
  if (turn) return turn;
  turn = {
    timestamp: ts !== null ? new Date(ts).toISOString() : null,
    role: 'assistant',
    category: 'assistant',
    model: model || engine.currentModel || null,
    tools: [],
    usage: null,
  };
  engine.turnsByKey.set(key, turn);
  engine.assistantTurns.push(turn);
  engine.session.turns.push(turn);
  engine.openAssistantTurnKey = key;
  return turn;
}

function attachToolToTurn(engine, turnId, toolName) {
  const key = cleanName(turnId, 160);
  let turn = key ? engine.turnsByKey.get(key) : null;
  if (!turn && !key && engine.openAssistantTurnKey) turn = engine.turnsByKey.get(engine.openAssistantTurnKey);
  if (!turn) return;
  if (!Array.isArray(turn.tools)) turn.tools = [];
  if (!turn.tools.includes(toolName)) turn.tools.push(toolName);
}

function processEvent(engine, event, lineNo) {
  const { collector, session } = engine;
  const type = cleanName(event.type, 120);
  collector.addEventType(type || '(missing)');
  collector.addFields(event, 0);
  const isSubagent = cleanName(event.agentId, 200) !== null;
  if (isSubagent) {
    session.privateData.subagentEventsSkipped += 1;
    return;
  }
  const ts = toMs(event.timestamp);
  if (ts !== null) addTimestamp(session, ts);
  if (event.id !== undefined && event.id !== null) {
    const idKey = String(event.id);
    if (engine.seenEventIds.has(idKey)) {
      warn(engine, 'duplicate_event_ids');
      return;
    }
    engine.seenEventIds.add(idKey);
  }
  engine.validEvents += 1;
  const data = isPlainObject(event.data) ? event.data : {};
  const durationWarningsBefore = session.warnings.length;

  if (type && type.startsWith('subagent.')) {
    // Parent-side subagent summaries duplicate child work; only schema is recorded.
    return;
  }

  switch (type) {
    case 'session.start': {
      const detected = cleanName(data.sessionId, 160);
      if (detected) {
        if (session.sessionId && session.sessionId !== detected) {
          warn(engine, 'multiple_session_ids');
        } else {
          session.sessionId = detected;
        }
      }
      maybeSetProject(engine, data);
      const startMs = toMs(data.startTime);
      if (startMs !== null) addTimestamp(session, startMs);
      break;
    }
    case 'session.resume': {
      engine.resumedCount += 1;
      maybeSetProject(engine, data);
      const resumeMs = toMs(data.resumeTime);
      if (resumeMs !== null) addTimestamp(session, resumeMs);
      const selected = cleanName(data.selectedModel, 120);
      if (selected) engine.currentModel = selected;
      break;
    }
    case 'session.model_change': {
      const next = cleanName(data.newModel, 120);
      if (next) engine.currentModel = next;
      break;
    }
    case 'user.message': {
      session.turns.push({
        timestamp: ts !== null ? new Date(ts).toISOString() : null,
        role: 'user',
        category: 'user',
        model: null,
        tools: [],
        usage: null,
      });
      if (ts === null) warn(engine, 'user_message_timestamp_missing');
      break;
    }
    case 'assistant.turn_start': {
      const key = assistantKeyFromData(data) || `turn-anon-${++engine.anonCounter}`;
      const existing = engine.turnsByKey.get(key);
      if (existing) {
        // Repeated turn_start on a resumed turn must not create a second turn.
        if (existing.model === null) existing.model = engine.currentModel || null;
      } else {
        getOrCreateAssistantTurn(engine, key, ts, engine.currentModel);
      }
      break;
    }
    case 'assistant.message': {
      let key = assistantKeyFromData(data);
      if (!key) key = engine.openAssistantTurnKey || `message-anon-${++engine.anonCounter}`;
      let turn = engine.turnsByKey.get(key);
      if (!turn) {
        // A message after the prior turn closed starts a new assistant turn.
        turn = getOrCreateAssistantTurn(engine, key, ts, cleanName(data.model, 120) || engine.currentModel);
      }
      const model = cleanName(data.model, 120);
      if (model) turn.model = model;
      if (Array.isArray(data.toolRequests)) {
        for (const req of data.toolRequests.slice(0, 200)) {
          const name = toolRequestName(req);
          if (name && !turn.tools.includes(name)) turn.tools.push(name);
        }
      }
      break;
    }
    case 'assistant.turn_end': {
      let key = assistantKeyFromData(data);
      if (!key) key = engine.openAssistantTurnKey || `turn-anon-${++engine.anonCounter}`;
      let turn = engine.turnsByKey.get(key);
      if (!turn) turn = getOrCreateAssistantTurn(engine, key, ts, engine.currentModel);
      const startMs = toMs(turn.timestamp);
      if (startMs !== null && ts !== null && ts >= startMs) {
        turn.durationMs = ts - startMs;
      }
      turn._closed = true;
      if (engine.openAssistantTurnKey === key) engine.openAssistantTurnKey = null;
      break;
    }
    case 'tool.execution_start': {
      const toolName = cleanName(data.toolName, 120);
      const callId = cleanName(data.toolCallId, 200) || cleanName(event.id, 200) || `tool-line-${lineNo}`;
      if (!toolName) {
        warn(engine, 'tool_name_missing', { partial: false });
        break;
      }
      if (engine.seenToolStarts.has(callId)) break; // same tool call repeated in resumed log
      engine.seenToolStarts.set(callId, { toolName, completeSeen: false });
      addTool(session, toolName, { newCall: true });
      attachToolToTurn(engine, data.turnId, toolName);
      break;
    }
    case 'tool.execution_complete': {
      const callId = cleanName(data.toolCallId, 200);
      let toolName = cleanName(data.toolName, 120);
      let pending = callId ? engine.seenToolStarts.get(callId) : null;
      let duplicateCompletion = false;
      if (pending) {
        if (pending.completeSeen) {
          duplicateCompletion = true;
          warn(engine, 'duplicate_tool_completion', { partial: false });
        }
        pending.completeSeen = true;
        toolName = pending.toolName;
      } else {
        if (!toolName) {
          warn(engine, 'tool_completion_without_start', { partial: false });
        } else {
          const key = callId || `tool-complete-${lineNo}`;
          if (!engine.seenToolStarts.has(key)) {
            engine.seenToolStarts.set(key, { toolName, completeSeen: true });
            addTool(session, toolName, { newCall: true });
            attachToolToTurn(engine, data.turnId, toolName);
            pending = engine.seenToolStarts.get(key);
            pending.completeSeen = true;
          }
        }
      }
      if (!duplicateCompletion && toolName && typeof data.success === 'boolean') {
        addTool(session, toolName, { newCall: false, success: data.success });
      }
      if (!duplicateCompletion) extractFileEditsFromComplete(data, session);
      break;
    }
    case 'session.usage_record': {
      engine.usageRecordCount += 1;
      const u = isPlainObject(data.usage) ? data.usage : data;
      const acct = isPlainObject(u.accounting) ? u.accounting : {};
      const keyParts = [
        data.apiCallIdFromUsageId, acct.usageId, u.usageId, u.apiCallId, data.apiCallId,
        (acct.sourceSessionId && acct.sequence !== undefined && acct.sequence !== null) ? `${acct.sourceSessionId}:${acct.sequence}` : null,
        (acct.sequence !== undefined && acct.sequence !== null) ? `seq:${acct.sequence}` : null,
        (typeof event.id === 'string' || typeof event.id === 'number') ? `event:${event.id}` : null,
        `line:${lineNo}`,
      ];
      const usageKey = keyParts.find((v) => typeof v === 'string' || typeof v === 'number');
      if (engine.seenUsageKeys.has(String(usageKey))) {
        warn(engine, 'duplicate_usage_records', { partial: false });
        break;
      }
      engine.seenUsageKeys.add(String(usageKey));
      engine.usageRecordTracker.add({
        input: u.inputTokens,
        output: u.outputTokens,
        cacheRead: u.cacheReadTokens,
        cacheWrite: u.cacheWriteTokens,
        reasoning: u.reasoningTokens,
      });
      break;
    }
    case 'model.model_call_success': {
      engine.modelCallSuccessCount += 1;
      const ru = isPlainObject(data.responseUsage) ? data.responseUsage : null;
      const promptDetails = isPlainObject(ru?.prompt_tokens_details) ? ru.prompt_tokens_details : null;
      const completionDetails = isPlainObject(ru?.completion_tokens_details) ? ru.completion_tokens_details : null;
      const keyParts = [
        data.callId, data.requestId, data.clientRequestId, data.serviceRequestId,
        data.modelCall?.api_id, data.modelCall?.request_id,
        (typeof event.id === 'string' || typeof event.id === 'number') ? `event:${event.id}` : null,
        `line:${lineNo}`,
      ];
      const key = keyParts.find((v) => typeof v === 'string' || typeof v === 'number');
      if (engine.seenModelCallKeys.has(String(key))) {
        warn(engine, 'duplicate_model_call_records', { partial: false });
        break;
      }
      engine.seenModelCallKeys.add(String(key));
      engine.modelCallTracker.add({
        input: ru?.prompt_tokens,
        output: ru?.completion_tokens,
        cacheRead: promptDetails?.cached_tokens,
        cacheWrite: promptDetails?.cache_creation_tokens,
        reasoning: completionDetails?.reasoning_tokens,
      });
      break;
    }
    case 'session.usage_checkpoint': {
      const snapshot = data.accountingSnapshot;
      if (engine.checkpointTracker.add(snapshot)) {
        // Checkpoints are cumulative; the tracker validates monotonic deltas.
      } else {
        warn(engine, 'checkpoint_snapshot_missing', { partial: false });
      }
      break;
    }
    case 'session.shutdown': {
      engine.hasShutdown = true;
      addModifiedFilesFromShutdown(data, session);
      break;
    }
    default:
      break;
  }
  if (session.warnings.length > durationWarningsBefore && engine.detectionWarnings.size > 0) {
    // warnings were already attached by warn()
  }
}

function finishEngine(engine, parseFailures, lineCount, oversizedLines, ctx, endedWithNewline = true) {
  const { session, collector } = engine;
  if (oversizedLines > 0) warn(engine, 'oversized_lines_skipped');
  for (const lineNo of parseFailures) {
    if (lineNo === lineCount && !endedWithNewline) warn(engine, 'truncated_final_line');
    else warn(engine, 'malformed_line');
  }
  if (engine.validEvents === 0 && parseFailures.length === 0 && oversizedLines === 0) {
    return { ok: false, error: { code: 'E_EMPTY_LOG', message: 'Events file has no entries' } };
  }
  if (engine.validEvents === 0) {
    return { ok: false, error: { code: 'E_NO_VALID_EVENTS', message: 'No valid events could be parsed' } };
  }
  if (!session.sessionId) {
    warn(engine, 'missing_session_id', { partial: false });
    session.sessionId = cleanName(ctx.sessionIdFromPath, 160) || null;
  }
  if (!engine.projectFromContext) {
    addWarning(session, 'missing_workspace_context');
    session.sourceConfidence = 'medium';
  }
  if (engine.resumedCount > 0) session.privateData.resumedCount = engine.resumedCount;
  session.privateData.hasShutdown = engine.hasShutdown;
  if (!engine.hasShutdown) {
    addWarning(session, 'session_without_shutdown');
    if (session.sourceConfidence === 'high') session.sourceConfidence = 'medium';
  }
  // Add models once per assistant turn (not per message or subagent event).
  for (const turn of engine.assistantTurns) {
    if (turn.model) addModel(session, turn.model, 1);
    delete turn._closed;
  }
  for (const turn of session.turns) delete turn._closed;

  const hasUsableUsageRecords = engine.usageRecordCount > 0 && engine.usageRecordTracker.numericFieldCount() > 0;
  const hasUsableModelCalls = engine.modelCallSuccessCount > 0 && engine.modelCallTracker.numericFieldCount() > 0;
  if (hasUsableUsageRecords) {
    engine.usageRecordTracker.finish(session.usage, session.metricAvailability, session, 'usage_record');
  } else if (hasUsableModelCalls) {
    engine.modelCallTracker.finish(session.usage, session.metricAvailability, session, 'model_call');
    addWarning(session, 'usage_from_model_call_success');
  } else if (engine.checkpointTracker.checkpointCount > 0) {
    engine.checkpointTracker.finish(session.usage, session.metricAvailability, session);
    addWarning(session, 'usage_from_cumulative_checkpoints');
  }
  if (session.status === 'ok' && engine.detectionWarnings.size === 0) session.sourceConfidence = session.sourceConfidence || 'high';
  else if (session.sourceConfidence === 'high') session.sourceConfidence = 'medium';
  session.privateData.formatVersion = 'events.jsonl';
  const finalized = finalizeSession(session, collector);
  finalized.privateData.eventCount = engine.validEvents;
  finalized.privateData.resumedCount = engine.resumedCount;
  return { ok: true, session: finalized };
}

export function parseCopilotCliText(text, ctx = {}) {
  const engine = createEngine(ctx);
  const raw = stripBom(String(text ?? ''));
  const lines = raw.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '' && /\r?\n$/.test(raw)) lines.pop();
  const parseFailures = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      parseFailures.push(i + 1);
      continue;
    }
    if (!isPlainObject(event)) {
      warn(engine, 'malformed_event_shape');
      continue;
    }
    processEvent(engine, event, i + 1);
  }
  return finishEngine(engine, parseFailures, lines.length, 0, ctx, /\r?\n$/.test(raw));
}

export async function parseCopilotCliFile(filePath, ctx = {}, options = {}) {
  const engine = createEngine(ctx);
  const parseFailures = [];
  let result;
  try {
    result = await forEachLine(filePath, {
      maxLineBytes: options.maxLineBytes,
      onLine: (line, lineNo) => {
        if (line.trim() === '') return;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          parseFailures.push(lineNo);
          return;
        }
        if (!isPlainObject(event)) {
          warn(engine, 'malformed_event_shape');
          return;
        }
        processEvent(engine, event, lineNo);
      },
    });
  } catch (error) {
    return { ok: false, error: { code: 'E_READ', message: error.message } };
  }
  return finishEngine(engine, parseFailures, result.lineCount, result.oversizedLines, ctx, result.endedWithNewline);
}
