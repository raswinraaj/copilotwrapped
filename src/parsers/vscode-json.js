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
import { stripBom } from '../io.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeText(value, max = 200) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

function addEditedFileEvents(session, request) {
  const events = request.editedFileEvents;
  if (!Array.isArray(events)) return;
  const limit = Math.min(events.length, 500);
  for (let i = 0; i < limit; i += 1) {
    const ev = events[i];
    const candidate = typeof ev === 'object' && ev ? (ev.uri ?? ev.resource ?? ev.path ?? ev) : ev;
    const ext = extensionFromCandidate(extractUriCandidate(candidate));
    if (ext) addFileExtension(session, ext);
  }
}

function addFileRefsFromResponsePart(session, part, kind) {
  if (!isPlainObject(part)) return;
  if (kind === 'textEditGroup' || kind === 'notebookEditGroup' || kind === 'workspaceEdit' || kind === 'externalEdit' || kind === 'multiDiffData') {
    for (const key of ['uri', 'resource', 'file', 'fileName', 'filePath', 'path', 'originalUri', 'modifiedUri']) {
      if (Object.prototype.hasOwnProperty.call(part, key)) {
        const ext = extensionFromCandidate(extractUriCandidate(part[key]));
        if (ext) addFileExtension(session, ext);
      }
    }
    if (Array.isArray(part.edits)) {
      for (const edit of part.edits.slice(0, 500)) {
        if (!isPlainObject(edit)) continue;
        for (const key of ['resource', 'uri', 'path', 'fileName', 'file']) {
          if (Object.prototype.hasOwnProperty.call(edit, key)) {
            const ext = extensionFromCandidate(extractUriCandidate(edit[key]));
            if (ext) addFileExtension(session, ext);
          }
        }
      }
    }
  }
}

function responsePartsOf(request) {
  if (Array.isArray(request.response)) return request.response;
  if (isPlainObject(request.response) && Array.isArray(request.response.entireResponse)) {
    return request.response.entireResponse;
  }
  return [];
}

function hasExplicitToolFailure(part) {
  if (part.isError === true || part.success === false) return true;
  if (typeof part.error === 'string' && part.error.length > 0) return true;
  return false;
}

function hasExplicitToolSuccess(part) {
  if (part.success === true || part.isError === false) return true;
  return false;
}

/**
 * Normalize a replayed/snapshot VS Code chat state. Only verified metadata is
 * read; prompt/response prose and thinking payloads are never copied.
 */
export function normalizeVscodeState(state, ctx = {}, extra = {}) {
  if (!isPlainObject(state) || !Array.isArray(state.requests)) {
    return {
      ok: false,
      error: {
        code: 'E_INVALID_STRUCTURE',
        message: 'VS Code chat state is missing a requests array',
      },
    };
  }
  const collector = extra.collector || ctx.collector || createSchemaCollector();
  collector.addFields(state, 0);
  const session = createSession({
    source: 'vscode',
    sourceRoot: ctx.sourceRoot,
    sourceRootKey: ctx.sourceRootKey,
    sourceFile: ctx.sourceFile,
    format: ctx.format || 'json',
    sessionId: safeText(state.sessionId, 120) || safeText(ctx.sessionIdFromPath, 120) || null,
  });
  if (!safeText(state.sessionId, 120)) addWarning(session, 'missing_session_id_using_filename');
  const customTitle = safeText(state.customTitle, 200);
  session.title = customTitle;
  session.hasTitle = Boolean(customTitle);

  if (state.version !== 3) {
    addWarning(session, `schema_version_${String(state.version ?? 'missing').slice(0, 24)}`);
    markStatus(session, 'partial');
    session.sourceConfidence = 'medium';
  }
  if (state.version === undefined || state.version === null) {
    // Still parseable if requests exist; this is a schema drift warning.
    markStatus(session, 'partial');
  }

  const created = toMs(state.creationDate);
  if (created !== null) addTimestamp(session, created);

  const ws = ctx.workspaceInfo;
  if (ws && (ws.workingDirectory || ws.displayName)) {
    if (ws.workingDirectory) {
      setProject(session, {
        workingDirectory: ws.workingDirectory,
        displayName: ws.displayName,
        attributionConfidence: ws.attributionConfidence || 'high',
      });
    } else {
      setProject(session, {
        folderless: Boolean(ws.folderless),
        displayName: ws.displayName,
        attributionConfidence: ws.attributionConfidence || 'medium',
      });
    }
  } else if (typeof state.workingDirectory === 'string' && state.workingDirectory.trim()) {
    setProject(session, {
      workingDirectory: state.workingDirectory,
      attributionConfidence: 'medium',
    });
    addWarning(session, 'workspace_attribution_from_session');
  } else if (ctx.folderless) {
    setProject(session, { folderless: true, displayName: 'Folderless', attributionConfidence: 'medium' });
  } else {
    setProject(session, { displayName: 'Unknown workspace', attributionConfidence: 'low' });
    addWarning(session, 'missing_workspace_attribution');
  }

  let respondedCount = 0;
  let outputNumericCount = 0;
  let outputTotal = 0;
  let inputNumericCount = 0;
  let inputTotal = 0;
  const seenToolCalls = new Set();
  const maxRequests = 20000;
  if (state.requests.length > maxRequests) {
    addWarning(session, 'request_list_truncated');
    markStatus(session, 'partial');
  }
  const requests = state.requests.slice(0, maxRequests);

  for (let reqIndex = 0; reqIndex < requests.length; reqIndex += 1) {
    const request = requests[reqIndex];
    if (!isPlainObject(request)) {
      addWarning(session, 'invalid_request_entry');
      markStatus(session, 'partial');
      continue;
    }
    collector.addFields(request, 0);
    const userTs = toMs(request.timestamp);
    const replyTs = toMs(request.responseTimestamp);
    const parts = responsePartsOf(request);
    const model = safeText(request.modelId, 120);

    if (userTs !== null) {
      session.turns.push({
        timestamp: new Date(userTs).toISOString(),
        role: 'user',
        category: 'user',
        model,
        tools: [],
        usage: null,
      });
      addTimestamp(session, userTs);
    } else {
      addWarning(session, 'request_timestamp_missing');
      markStatus(session, 'partial');
    }

    const hasResponse = replyTs !== null || parts.length > 0 || (request.response !== undefined && request.response !== null) || request.result !== undefined;
    const turnTools = [];
    for (let partIndex = 0; partIndex < parts.length && partIndex < 2000; partIndex += 1) {
      const part = parts[partIndex];
      if (!isPlainObject(part)) continue;
      const kind = safeText(part.kind, 80) || 'unknown';
      collector.addResponsePartKind(kind);
      if (kind === 'thinking') continue; // Never inspect or emit thinking text.
      if (kind === 'toolInvocationSerialized' || kind === 'prepareToolInvocation' || kind === 'toolInvocation') {
        collector.addToolPartKind(kind);
        const toolName = safeText(part.toolId, 120) || safeText(part.toolName, 120);
        if (toolName) {
          const callId = safeText(part.toolCallId, 160);
          const key = callId || `${reqIndex}:${partIndex}:${toolName}`;
          if (!seenToolCalls.has(key)) {
            seenToolCalls.add(key);
            const success = hasExplicitToolFailure(part) ? false : hasExplicitToolSuccess(part) ? true : undefined;
            addTool(session, toolName, { newCall: true, success });
            if (!turnTools.includes(toolName)) turnTools.push(toolName);
          }
        }
      }
      addFileRefsFromResponsePart(session, part, kind);
    }
    addEditedFileEvents(session, request);

    const elapsed = finiteNonNegative(request.elapsedMs);
    if (hasResponse) {
      respondedCount += 1;
      const completionTokens = finiteNonNegative(request.completionTokens);
      const promptTokens = finiteNonNegative(request.promptTokens);
      const usage = {};
      if (outputTotal !== null && completionTokens !== null) {
        outputNumericCount += 1;
        outputTotal += completionTokens;
        usage.output = completionTokens;
      }
      if (promptTokens !== null) {
        inputNumericCount += 1;
        inputTotal += promptTokens;
        usage.input = promptTokens;
      }
      if (model) addModel(session, model, 1);
      const assistantTs = replyTs ?? userTs;
      if (replyTs === null && userTs !== null) addWarning(session, 'response_timestamp_missing');
      session.turns.push({
        timestamp: assistantTs !== null ? new Date(assistantTs).toISOString() : null,
        role: 'assistant',
        category: 'assistant',
        model,
        tools: turnTools,
        durationMs: elapsed,
        usage: Object.keys(usage).length ? usage : null,
      });
      if (replyTs !== null) addTimestamp(session, replyTs);
    } else if (parts.length === 0) {
      // A request without a response still counts as a user turn, not an assistant turn.
      const completionTokens = finiteNonNegative(request.completionTokens);
      if (completionTokens !== null) {
        outputNumericCount += 1;
        outputTotal += completionTokens;
      }
    }
  }

  const requestCount = requests.length;
  if (requestCount > 0) {
    session.usage.requestCount = requestCount;
    session.metricAvailability.requestCount = 'available';
  }
  if (outputNumericCount > 0) {
    session.usage.output = outputTotal;
    session.metricAvailability.output = outputNumericCount === respondedCount ? 'available' : 'partial';
    if (outputNumericCount !== respondedCount) addWarning(session, 'output_tokens_partial');
  }
  if (inputNumericCount > 0) {
    session.usage.input = inputTotal;
    // promptTokens mirrors the latest model call's prompt size, not all calls.
    session.metricAvailability.input = 'partial';
    addWarning(session, 'input_tokens_partial_semantics');
  }

  for (const warning of extra.warnings || []) addWarning(session, warning);
  if (extra.status) markStatus(session, extra.status);
  if (extra.sourceConfidence) session.sourceConfidence = extra.sourceConfidence;
  if (respondedCount === 0) {
    session.sourceConfidence = session.sourceConfidence === 'high' ? 'medium' : session.sourceConfidence;
  }
  return { ok: true, session: finalizeSession(session, collector) };
}

/**
 * Leniently parse a complete legacy VS Code .json chat snapshot.
 */
export function parseVscodeJsonText(text, ctx = {}) {
  let parsed;
  try {
    parsed = JSON.parse(stripBom(String(text ?? '')));
  } catch (error) {
    return {
      ok: false,
      error: { code: 'E_JSON_PARSE', message: `Invalid JSON snapshot: ${error.message}` },
    };
  }
  return normalizeVscodeState(parsed, { ...ctx, format: 'json' });
}
