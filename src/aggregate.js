import { finiteNonNegative, USAGE_FIELDS, categorizeExtension, SCHEMA_VERSION } from './schema.js';
import { computeIntervals, unionIntervalsMs } from './normalize.js';
import { computeCostEstimate, DEFAULT_PRICE_TABLE } from './pricing.js';

const IDLE_CAP_MS = 10 * 60 * 1000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SOURCE_KEYS = { 'copilot-cli': 'copilotCli', vscode: 'vscode' };

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function localDateKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function localMonthKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function localHour(ms) {
  return new Date(ms).getHours();
}

function localWeekdayIndex(ms) {
  return (new Date(ms).getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
}

function dayNumber(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

function parseIsoMs(iso) {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const s = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
  return s || null;
}

function normalizeSourceFilter(source) {
  if (source === undefined || source === null || source === '' || source === 'all') return 'all';
  if (source === 'cli' || source === 'copilot-cli') return 'cli';
  if (source === 'vscode') return 'vscode';
  throw new Error(`Unsupported source filter: ${source}`);
}

function sessionTimestamps(session) {
  const p = session.privateData || {};
  const out = [];
  if (Array.isArray(p.activityTimestamps)) {
    for (const ts of p.activityTimestamps) if (isFiniteNumber(ts)) out.push(ts);
  }
  if (out.length === 0) {
    if (Array.isArray(session.turns)) {
      for (const turn of session.turns) {
        const ms = parseIsoMs(turn?.timestamp);
        if (ms !== null) out.push(ms);
      }
    }
    const created = parseIsoMs(session.createdAt);
    const updated = parseIsoMs(session.updatedAt);
    if (created !== null) out.push(created);
    if (updated !== null) out.push(updated);
  }
  return out;
}

function minMaxTimestamp(timestamps) {
  let min = null;
  let max = null;
  for (const ts of timestamps) {
    if (!isFiniteNumber(ts)) continue;
    if (min === null || ts < min) min = ts;
    if (max === null || ts > max) max = ts;
  }
  return { min, max };
}

function sessionSpanMs(session, timestamps) {
  const p = session.privateData || {};
  let start = isFiniteNumber(p.createdAtMs) ? p.createdAtMs : parseIsoMs(session.createdAt);
  let end = isFiniteNumber(p.updatedAtMs) ? p.updatedAtMs : parseIsoMs(session.updatedAt);
  if (start === null && end === null && timestamps.length) {
    const mm = minMaxTimestamp(timestamps);
    start = mm.min;
    end = mm.max;
  }
  if (start === null && end === null) return null;
  if (start === null) start = end;
  if (end === null) end = start;
  return Math.max(0, end - start);
}

function sessionStartMs(session, timestamps) {
  const p = session.privateData || {};
  if (isFiniteNumber(p.createdAtMs)) return p.createdAtMs;
  const fromIso = parseIsoMs(session.createdAt);
  if (fromIso !== null) return fromIso;
  if (timestamps.length) return minMaxTimestamp(timestamps).min;
  return null;
}

function sessionEndMs(session, timestamps) {
  const p = session.privateData || {};
  if (isFiniteNumber(p.updatedAtMs)) return p.updatedAtMs;
  const fromIso = parseIsoMs(session.updatedAt);
  if (fromIso !== null) return fromIso;
  if (timestamps.length) return minMaxTimestamp(timestamps).max;
  return null;
}

const FOCUS_EXCLUDED_KEYS = new Set(['folderless', 'unattributed']);
const SOURCE_LABELS = { 'copilot-cli': 'GitHub Copilot CLI', vscode: 'VS Code Copilot Chat' };

function isAttributedProjectKey(key) {
  return typeof key === 'string' && key !== '' && !FOCUS_EXCLUDED_KEYS.has(key);
}

function roundTo(value, digits) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function localQuarterKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

/**
 * Earliest dated session in view. Fields that were never recorded are omitted
 * rather than filled in. Project names follow the same aliasing as the
 * Projects slide because the record keeps a `projectKey`.
 */
function computeOrigin(sortedRecords, activity, generatedAt) {
  const first = sortedRecords.find((r) => r.startMs !== null);
  if (!first) return null;
  const date = localDateKey(first.startMs);
  const origin = { date };
  if (SOURCE_LABELS[first.source]) {
    origin.source = first.source;
    origin.sourceLabel = SOURCE_LABELS[first.source];
  }
  if (isAttributedProjectKey(first.projectKey)) {
    origin.projectKey = first.projectKey;
    origin.projectDisplayName = first.projectDisplayName;
  }
  if (first.models.length) origin.models = [...first.models].sort();
  const generatedMs = parseIsoMs(generatedAt);
  let refKey = generatedMs !== null ? localDateKey(generatedMs) : null;
  let ref = 'generated';
  if (!refKey || dayNumber(refKey) < dayNumber(date)) {
    refKey = activity.range ? activity.range.end : null;
    ref = 'lastActive';
  }
  if (refKey && dayNumber(refKey) >= dayNumber(date)) {
    origin.daysSince = dayNumber(refKey) - dayNumber(date);
    origin.daysSinceRef = ref;
  }
  return origin;
}

/** Then-vs-now: first active month against the busiest month. */
function computeGrowth(monthly) {
  const active = monthly.filter((m) => m.turns > 0);
  if (active.length < 2) return null;
  const first = active[0];
  let peak = active[0];
  for (const m of active) if (m.turns > peak.turns) peak = m;
  if (peak.month === first.month) return null;
  const ratio = peak.turns / first.turns;
  return {
    firstMonth: first.month,
    firstTurns: first.turns,
    peakMonth: peak.month,
    peakTurns: peak.turns,
    multiple: ratio >= 10 ? Math.round(ratio) : roundTo(ratio, 1),
    activeMonths: active.length,
  };
}

/** When each model first and last showed up, plus the leading model per quarter. */
function computeModelJourney(sortedRecords) {
  const byModel = new Map();
  const quarters = new Map();
  for (const r of sortedRecords) {
    if (r.startMs === null || !r.modelCounts || r.modelCounts.size === 0) continue;
    const lastMs = r.endMs !== null && r.endMs >= r.startMs ? r.endMs : r.startMs;
    const qKey = localQuarterKey(r.startMs);
    if (!quarters.has(qKey)) quarters.set(qKey, new Map());
    const q = quarters.get(qKey);
    for (const [name, count] of r.modelCounts) {
      const m = byModel.get(name) || { name, firstMs: r.startMs, lastMs, turns: 0 };
      if (r.startMs < m.firstMs) m.firstMs = r.startMs;
      if (lastMs > m.lastMs) m.lastMs = lastMs;
      m.turns += count;
      byModel.set(name, m);
      q.set(name, (q.get(name) || 0) + count);
    }
  }
  if (byModel.size === 0) return null;
  const top = [...byModel.values()]
    .sort((a, b) => b.turns - a.turns || a.name.localeCompare(b.name))
    .slice(0, 6)
    .map((m) => ({ name: m.name, firstSeen: localDateKey(m.firstMs), lastSeen: localDateKey(m.lastMs), turns: m.turns }))
    .sort((a, b) => a.firstSeen.localeCompare(b.firstSeen) || b.turns - a.turns || a.name.localeCompare(b.name));
  const quarterLeaders = [...quarters.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([quarter, counts]) => {
      let model = null;
      let turns = 0;
      let total = 0;
      for (const [name, count] of counts) {
        total += count;
        if (count > turns || (count === turns && model !== null && name.localeCompare(model) < 0)) {
          model = name;
          turns = count;
        }
      }
      return { quarter, model, turns, share: total > 0 ? roundTo(turns / total, 2) : null };
    });
  return { totalModels: byModel.size, models: top, quarters: quarterLeaders };
}

/** How many attributed projects were touched per active day. */
function computeFocus(sortedRecords) {
  const days = new Map();
  const projects = new Set();
  for (const r of sortedRecords) {
    if (r.startMs === null || !isAttributedProjectKey(r.projectKey)) continue;
    const key = localDateKey(r.startMs);
    if (!days.has(key)) days.set(key, new Set());
    days.get(key).add(r.projectKey);
    projects.add(r.projectKey);
  }
  if (days.size === 0) return null;
  let sum = 0;
  let single = 0;
  let busiest = null;
  for (const date of [...days.keys()].sort()) {
    const n = days.get(date).size;
    sum += n;
    if (n === 1) single += 1;
    if (!busiest || n > busiest.projects) busiest = { date, projects: n };
  }
  const avgProjectsPerDay = roundTo(sum / days.size, 1);
  const singleProjectShare = Math.round((single / days.size) * 100);
  let style = 'balanced';
  if (singleProjectShare >= 60) style = 'deep';
  else if (avgProjectsPerDay >= 2.5) style = 'juggler';
  return {
    distinctProjects: projects.size,
    activeDays: days.size,
    avgProjectsPerDay,
    mostSwitchedDay: busiest,
    singleProjectDays: single,
    singleProjectShare,
    style,
  };
}

/**
 * Deterministic personality derived solely from aggregate numbers/labels.
 * It never reads project names, prompts, responses or any raw content.
 */
export function derivePersonality({ totals, activity, tools, projects, sources }) {
  const turns = totals.turns;
  if (totals.sessions === 0 || turns === 0) {
    return {
      title: 'Fresh Start',
      blurb: 'Not enough local Copilot activity was recorded in this period to determine a personality yet.',
      traits: ['Awaiting local session data'],
    };
  }
  const cliTurns = sources.copilotCli.turns;
  const vsTurns = sources.vscode.turns;
  const cliShare = turns > 0 ? cliTurns / turns : 0;
  const vsShare = turns > 0 ? vsTurns / turns : 0;
  let sourceLabel;
  let sourceTrait;
  if (cliShare >= 0.65) {
    sourceLabel = 'Terminal Native';
    sourceTrait = `Terminal-forward: ${Math.round(cliShare * 100)}% of turns in GitHub Copilot CLI`;
  } else if (vsShare >= 0.65) {
    sourceLabel = 'Editor Insider';
    sourceTrait = `Editor-forward: ${Math.round(vsShare * 100)}% of turns in VS Code Copilot Chat`;
  } else if (cliTurns === 0 && vsTurns === 0) {
    sourceLabel = 'Quiet Operator';
    sourceTrait = 'Turns recorded without a source split';
  } else {
    sourceLabel = 'Hybrid Operator';
    sourceTrait = `Balanced across CLI (${Math.round(cliShare * 100)}%) and VS Code (${Math.round(vsShare * 100)}%)`;
  }
  const hour = activity.primeHour ? activity.primeHour.hour : null;
  let timeLabel;
  let timeTrait;
  if (hour === null) {
    timeLabel = 'Any-Hour';
    timeTrait = 'Prime time not recorded';
  } else if (hour >= 5 && hour < 12) {
    timeLabel = 'Morning Shipper';
    timeTrait = `Morning momentum with a ${pad2(hour)}:00 peak`;
  } else if (hour >= 12 && hour < 17) {
    timeLabel = 'Afternoon Builder';
    timeTrait = `Afternoon focus with a ${pad2(hour)}:00 peak`;
  } else if (hour >= 17 && hour < 22) {
    timeLabel = 'Evening Engineer';
    timeTrait = `Evening sessions peaking around ${pad2(hour)}:00`;
  } else {
    timeLabel = 'Night Owl';
    timeTrait = `Late-night sessions peaking around ${pad2(hour)}:00`;
  }
  const toolCount = tools.length;
  let toolLabel;
  if (toolCount >= 8) toolLabel = 'Toolsmith';
  else if (toolCount >= 3) toolLabel = 'Multi-Tooler';
  else if (toolCount >= 1) toolLabel = 'Focused Operator';
  else toolLabel = 'Unaided';
  const projectCount = projects.length;
  const traits = [
    sourceTrait,
    timeTrait,
    `${toolCount} distinct tool${toolCount === 1 ? '' : 's'} recorded`,
    `${projectCount} project${projectCount === 1 ? '' : 's'} in view`,
  ];
  if (activity.longestStreak.days >= 7) traits.push(`Streak keeper: ${activity.longestStreak.days} days in a row`);
  else if (activity.longestStreak.days >= 3) traits.push(`${activity.longestStreak.days}-day active streak`);
  if (totals.sessions >= 20 || turns >= 200) traits.push('High-volume marathoner');
  else if (totals.sessions >= 5) traits.push('Consistent regular');
  else traits.push('Focused starter');
  const title = `${timeLabel} ${sourceLabel}`;
  const blurb = `${timeLabel} ${sourceLabel}: ${totals.turns} turn${totals.turns === 1 ? '' : 's'} across ${totals.sessions} session${totals.sessions === 1 ? '' : 's'}, with ${toolLabel.toLowerCase()} tendencies and an estimated ${Math.round(activity.estimatedActiveMs / 60000)} active minute${Math.round(activity.estimatedActiveMs / 60000) === 1 ? '' : 's'}.`;
  return { title, blurb, traits, labels: { time: timeLabel, source: sourceLabel, tools: toolLabel } };
}

export function aggregateSessions(sessionsInput, options = {}) {
  const sessionsAll = Array.isArray(sessionsInput) ? sessionsInput : [];
  const sourceFilter = normalizeSourceFilter(options.source);
  const all = Boolean(options.all);
  let year = all ? null : Number.isInteger(options.year) ? options.year : new Date().getFullYear();
  if (!all && (year < 2000 || year > 2100)) throw new Error('Year must be an integer between 2000 and 2100');
  const generatedAt = typeof options.generatedAt === 'string' ? options.generatedAt : new Date().toISOString();
  const name = cleanName(options.name);
  const synthetic = Boolean(options.synthetic);
  const privacyPrivate = Boolean(options.privacyPrivate);

  const coverageFilters = { source: sourceFilter, year: all ? 'all' : year, sourceExcluded: 0, yearExcluded: 0, undatedExcluded: 0 };
  const included = [];
  for (const session of sessionsAll) {
    if (!session || typeof session !== 'object') continue;
    if (sourceFilter === 'cli' && session.source !== 'copilot-cli') { coverageFilters.sourceExcluded += 1; continue; }
    if (sourceFilter === 'vscode' && session.source !== 'vscode') { coverageFilters.sourceExcluded += 1; continue; }
    const timestamps = sessionTimestamps(session);
    const startMs = sessionStartMs(session, timestamps);
    if (!all) {
      if (startMs === null) { coverageFilters.undatedExcluded += 1; continue; }
      if (new Date(startMs).getFullYear() !== year) { coverageFilters.yearExcluded += 1; continue; }
    }
    included.push({ session, timestamps, startMs, endMs: sessionEndMs(session, timestamps) });
  }

  const totals = {
    sessions: 0,
    turns: 0,
    userTurns: 0,
    assistantTurns: 0,
    sources: {
      copilotCli: { label: 'GitHub Copilot CLI', sessions: 0, turns: 0, userTurns: 0, assistantTurns: 0 },
      vscode: { label: 'VS Code Copilot Chat', sessions: 0, turns: 0, userTurns: 0, assistantTurns: 0 },
    },
  };
  const dayTurns = new Map();
  const monthTurns = new Map();
  const weekdayTurns = new Array(7).fill(0);
  const hourTurns = new Array(24).fill(0);
  const activeDates = new Set();
  const allIntervals = [];
  const projectMap = new Map();
  const modelMap = new Map();
  const toolMap = new Map();
  const extMap = new Map();
  const catMap = new Map();
  const warningsSet = new Set();
  const statuses = { ok: 0, partial: 0, unsupported: 0 };
  const confidence = { high: 0, medium: 0, low: 0 };
  const schemaFingerprints = new Set();
  const sessionRecords = [];
  const sourceStats = {
    copilotCli: { sessions: 0, ok: 0, partial: 0, unsupported: 0 },
    vscode: { sessions: 0, ok: 0, partial: 0, unsupported: 0 },
  };

  for (const item of included) {
    const { session, timestamps, startMs, endMs } = item;
    const sourceKey = SOURCE_KEYS[session.source] || null;
    const turnsList = Array.isArray(session.turns) ? session.turns : [];
    let userTurns = 0;
    let assistantTurns = 0;
    for (const turn of turnsList) {
      if (!turn || typeof turn !== 'object') continue;
      const role = turn.role || turn.category;
      if (role === 'assistant') assistantTurns += 1;
      else if (role === 'user') userTurns += 1;
      const ts = parseIsoMs(turn.timestamp);
      if (ts === null) continue;
      const dateKey = localDateKey(ts);
      dayTurns.set(dateKey, (dayTurns.get(dateKey) || 0) + 1);
      const monthKey = localMonthKey(ts);
      monthTurns.set(monthKey, (monthTurns.get(monthKey) || 0) + 1);
      weekdayTurns[localWeekdayIndex(ts)] += 1;
      hourTurns[localHour(ts)] += 1;
    }
    for (const ts of timestamps) activeDates.add(localDateKey(ts));
    const intervals = computeIntervals(timestamps, IDLE_CAP_MS);
    for (const interval of intervals) allIntervals.push(interval);
    const estimatedActiveMs = unionIntervalsMs(intervals);
    const durationMs = sessionSpanMs(session, timestamps);
    const sessionTurns = turnsList.length || (userTurns + assistantTurns);

    totals.sessions += 1;
    totals.turns += sessionTurns;
    totals.userTurns += userTurns;
    totals.assistantTurns += assistantTurns;
    if (sourceKey) {
      const sourceTotals = totals.sources[sourceKey];
      sourceTotals.sessions += 1;
      sourceTotals.turns += sessionTurns;
      sourceTotals.userTurns += userTurns;
      sourceTotals.assistantTurns += assistantTurns;
    }
    const status = ['ok', 'partial', 'unsupported'].includes(session.status) ? session.status : 'partial';
    statuses[status] += 1;
    if (sourceKey) {
      sourceStats[sourceKey].sessions += 1;
      sourceStats[sourceKey][status] += 1;
    }
    const conf = ['high', 'medium', 'low'].includes(session.sourceConfidence) ? session.sourceConfidence : 'low';
    confidence[conf] += 1;
    if (typeof session.schemaFingerprint === 'string') schemaFingerprints.add(session.schemaFingerprint);
    for (const warning of session.warnings || []) {
      if (typeof warning === 'string' && warning) warningsSet.add(warning.slice(0, 200));
    }

    // Project aggregation
    const projectKey = typeof session.project?.normalizedKey === 'string' ? session.project.normalizedKey : 'unattributed';
    const projectDisplayName = typeof session.project?.displayName === 'string' && session.project.displayName
      ? session.project.displayName.slice(0, 100)
      : 'Unknown workspace';
    if (!projectMap.has(projectKey)) {
      projectMap.set(projectKey, {
        normalizedKey: projectKey,
        displayNames: new Map(),
        sessions: 0,
        turns: 0,
        intervals: [],
      });
    }
    const proj = projectMap.get(projectKey);
    proj.displayNames.set(projectDisplayName, (proj.displayNames.get(projectDisplayName) || 0) + 1);
    proj.sessions += 1;
    proj.turns += sessionTurns;
    for (const interval of intervals) proj.intervals.push(interval);

    // Models
    const sessionModelNames = new Set();
    const sessionModelCounts = new Map();
    for (const model of session.models || []) {
      if (!model || typeof model.name !== 'string' || !model.name.trim()) continue;
      const modelName = model.name.trim().slice(0, 120);
      const count = finiteNonNegative(model.count) ?? 0;
      if (count <= 0) continue;
      sessionModelNames.add(modelName);
      sessionModelCounts.set(modelName, (sessionModelCounts.get(modelName) || 0) + count);
      if (!modelMap.has(modelName)) modelMap.set(modelName, { name: modelName, turns: 0, sessions: 0 });
      modelMap.get(modelName).turns += count;
    }
    for (const modelName of sessionModelNames) modelMap.get(modelName).sessions += 1;

    // Tools
    for (const tool of session.tools || []) {
      if (!tool || typeof tool.name !== 'string' || !tool.name.trim()) continue;
      const toolName = tool.name.trim().slice(0, 120);
      if (!toolMap.has(toolName)) toolMap.set(toolName, { name: toolName, count: 0, success: 0, failure: 0 });
      const t = toolMap.get(toolName);
      t.count += finiteNonNegative(tool.count) ?? 0;
      if (isFiniteNumber(tool.success) && tool.success > 0) t.success += tool.success;
      if (isFiniteNumber(tool.failure) && tool.failure > 0) t.failure += tool.failure;
    }

    // Touched file extensions / categories
    for (const ext of session.touchedFileExtensions || []) {
      if (!ext || typeof ext.extension !== 'string') continue;
      extMap.set(ext.extension, (extMap.get(ext.extension) || 0) + (finiteNonNegative(ext.count) ?? 0));
    }
    for (const cat of session.touchedFileCategories || []) {
      if (!cat || typeof cat.category !== 'string') continue;
      catMap.set(cat.category, (catMap.get(cat.category) || 0) + (finiteNonNegative(cat.count) ?? 0));
    }

    sessionRecords.push({
      source: session.source,
      projectKey,
      projectDisplayName,
      turns: sessionTurns,
      userTurns,
      assistantTurns,
      durationMs,
      estimatedActiveMs,
      startMs,
      endMs,
      createdAt: session.createdAt || null,
      updatedAt: session.updatedAt || null,
      models: [...sessionModelNames],
      modelCounts: sessionModelCounts,
    });
  }

  // Fall back to recomputing categories from extensions if a parser never
  // produced category entries.
  if (catMap.size === 0 && extMap.size > 0) {
    for (const [extension, count] of extMap.entries()) {
      const category = categorizeExtension(extension);
      catMap.set(category, (catMap.get(category) || 0) + count);
    }
  }

  // Activity aggregations
  const sortedDates = [...activeDates].sort();
  const daily = sortedDates.map((date) => ({ date, turns: dayTurns.get(date) || 0 }));
  const monthly = [...monthTurns.entries()]
    .map(([month, turns]) => ({ month, turns }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const weekdays = WEEKDAYS.map((weekday, index) => ({ weekday, index, turns: weekdayTurns[index] }));
  let busiestDay = null;
  for (const entry of daily) {
    if (entry.turns <= 0) continue;
    if (!busiestDay || entry.turns > busiestDay.turns || (entry.turns === busiestDay.turns && entry.date < busiestDay.date)) {
      busiestDay = { date: entry.date, turns: entry.turns };
    }
  }
  let primeHour = null;
  for (let hour = 0; hour < 24; hour += 1) {
    const turns = hourTurns[hour];
    if (turns <= 0) continue;
    if (!primeHour || turns > primeHour.turns) primeHour = { hour, turns };
  }
  let busiestWeekday = null;
  for (const wd of weekdays) {
    if (wd.turns <= 0) continue;
    if (!busiestWeekday || wd.turns > busiestWeekday.turns) busiestWeekday = { weekday: wd.weekday, index: wd.index, turns: wd.turns };
  }
  let longestStreak = { days: 0, start: null, end: null };
  if (sortedDates.length > 0) {
    let runStart = sortedDates[0];
    let runPrev = sortedDates[0];
    let runDays = 1;
    let best = { days: 1, start: sortedDates[0], end: sortedDates[0] };
    for (let i = 1; i < sortedDates.length; i += 1) {
      const cur = sortedDates[i];
      if (dayNumber(cur) === dayNumber(runPrev) + 1) {
        runDays += 1;
        runPrev = cur;
      } else {
        runStart = cur;
        runPrev = cur;
        runDays = 1;
      }
      if (runDays > best.days) best = { days: runDays, start: runStart, end: runPrev };
    }
    longestStreak = best;
  }
  const estimatedActiveMs = unionIntervalsMs(allIntervals);

  // Projects
  const projects = [...projectMap.values()]
    .map((p) => {
      let displayName = 'Unknown workspace';
      let bestCount = -1;
      for (const [candidate, count] of p.displayNames.entries()) {
        if (count > bestCount || (count === bestCount && candidate.localeCompare(displayName) < 0)) {
          displayName = candidate;
          bestCount = count;
        }
      }
      return {
        normalizedKey: p.normalizedKey,
        displayName,
        sessions: p.sessions,
        turns: p.turns,
        estimatedActiveMs: unionIntervalsMs(p.intervals),
      };
    })
    .sort((a, b) => b.sessions - a.sessions || b.turns - a.turns || a.displayName.localeCompare(b.displayName) || a.normalizedKey.localeCompare(b.normalizedKey));

  const models = [...modelMap.values()].sort((a, b) => b.turns - a.turns || a.name.localeCompare(b.name));
  const tools = [...toolMap.values()]
    .map((t) => ({
      name: t.name,
      count: t.count,
      success: t.success > 0 ? t.success : null,
      failure: t.failure > 0 ? t.failure : null,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const extensions = [...extMap.entries()]
    .map(([extension, count]) => ({ extension, count }))
    .filter((e) => e.count > 0)
    .sort((a, b) => b.count - a.count || a.extension.localeCompare(b.extension));
  const categories = [...catMap.entries()]
    .map(([category, count]) => ({ category, count }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  // Session records: safe aggregate-only summaries (no session ID/title/path).
  const sortedRecords = [...sessionRecords].sort((a, b) => {
    const aStart = a.startMs ?? Number.POSITIVE_INFINITY;
    const bStart = b.startMs ?? Number.POSITIVE_INFINITY;
    if (aStart !== bStart) return aStart - bStart;
    return a.projectKey.localeCompare(b.projectKey) || String(a.source).localeCompare(String(b.source)) || b.turns - a.turns;
  });
  const safeRecord = (r) => ({
    source: r.source,
    projectKey: r.projectKey,
    projectDisplayName: r.projectDisplayName,
    turns: r.turns,
    userTurns: r.userTurns,
    assistantTurns: r.assistantTurns,
    durationMs: r.durationMs,
    estimatedActiveMs: r.estimatedActiveMs,
    models: [...r.models].sort(),
    startedAt: r.startMs !== null ? new Date(r.startMs).toISOString() : null,
    endedAt: r.endMs !== null ? new Date(r.endMs).toISOString() : null,
  });
  let longestSession = null;
  let marathonSession = null;
  for (const r of sortedRecords) {
    if (r.durationMs !== null) {
      if (!longestSession || r.durationMs > longestSession.durationMs ||
          (r.durationMs === longestSession.durationMs && r.turns > longestSession.turns)) {
        longestSession = r;
      }
    }
    if (!marathonSession || r.turns > marathonSession.turns ||
        (r.turns === marathonSession.turns && (r.durationMs ?? -1) > (marathonSession.durationMs ?? -1))) {
      marathonSession = r;
    }
  }

  const activity = {
    activeDays: activeDates.size,
    estimatedActiveMs,
    activeTimeIsEstimate: true,
    idleGapCapMs: IDLE_CAP_MS,
    daily,
    monthly,
    weekdays,
    hours: hourTurns,
    busiestDay,
    primeHour,
    busiestWeekday,
    range: sortedDates.length ? { start: sortedDates[0], end: sortedDates[sortedDates.length - 1] } : null,
    longestStreak,
    longestSession: longestSession ? safeRecord(longestSession) : null,
    marathonSession: marathonSession ? safeRecord(marathonSession) : null,
  };

  const origin = computeOrigin(sortedRecords, activity, generatedAt);
  const growth = computeGrowth(monthly);
  const modelJourney = computeModelJourney(sortedRecords);
  const focus = computeFocus(sortedRecords);

  // Usage aggregation with honest availability.
  const usage = { input: null, output: null, cacheRead: null, cacheWrite: null, reasoning: null, requestCount: null };
  const metricAvailability = { input: 'unavailable', output: 'unavailable', cacheRead: 'unavailable', cacheWrite: 'unavailable', reasoning: 'unavailable', requestCount: 'unavailable' };
  const metricCoverage = {};
  const metricFields = [...USAGE_FIELDS, 'requestCount'];
  for (const field of metricFields) {
    let sum = 0;
    let contributing = 0;
    let partial = 0;
    let missing = 0;
    let allAvailable = true;
    for (const { session } of included) {
      const raw = session.usage ? session.usage[field] : null;
      const value = finiteNonNegative(raw);
      const av = session.metricAvailability?.[field];
      if (value === null || av === 'unavailable' || av === undefined) {
        missing += 1;
        continue;
      }
      contributing += 1;
      sum += value;
      if (av === 'partial') {
        partial += 1;
        allAvailable = false;
      } else if (av !== 'available') {
        partial += 1;
        allAvailable = false;
      }
    }
    let availability;
    if (contributing === 0) availability = 'unavailable';
    else if (allAvailable && contributing === included.length && partial === 0 && missing === 0) availability = 'available';
    else availability = 'partial';
    if (contributing > 0) usage[field] = sum;
    metricAvailability[field] = availability;
    metricCoverage[field] = {
      availability,
      recordedBy: contributing,
      partialBy: partial,
      missingBy: missing,
      sessions: included.length,
      unit: field === 'requestCount' ? 'requests' : 'tokens',
    };
  }
  const tokenFields = USAGE_FIELDS.filter((f) => metricAvailability[f] !== 'unavailable' && usage[f] !== null);
  const canShowTokenSlide = tokenFields.length > 0;
  const cost = computeCostEstimate({
    models: models.map((m) => m.name),
    usage,
    metricAvailability,
    priceTable: options.priceTable || DEFAULT_PRICE_TABLE,
  });

  const personality = derivePersonality({
    totals,
    activity,
    tools,
    projects,
    sources: totals.sources,
  });

  const sessionsWithWarnings = included.reduce((acc, item) => acc + ((item.session.warnings || []).length > 0 ? 1 : 0), 0);
  let overall;
  if (totals.sessions === 0 || totals.turns === 0) overall = 'limited';
  else if (statuses.ok === totals.sessions && warningsSet.size === 0 && coverageFilters.undatedExcluded === 0 &&
    metricFields.every((f) => metricAvailability[f] === 'available')) overall = 'complete';
  else overall = 'partial';
  const coverage = {
    overall,
    showSlide: totals.sessions > 0 && overall !== 'complete',
    sources: {
      copilotCli: sourceStats.copilotCli,
      vscode: sourceStats.vscode,
    },
    statuses,
    sourceConfidence: confidence,
    metrics: metricCoverage,
    warnings: [...warningsSet].sort(),
    sessionsWithWarnings,
    filters: coverageFilters,
    schemaFingerprints: [...schemaFingerprints].sort(),
  };

  const aggregate = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt,
    year,
    yearLabel: all ? 'All time' : String(year),
    all,
    sourceSelection: sourceFilter,
    synthetic,
    syntheticLabel: synthetic ? 'Synthetic demo data — not real activity' : null,
    privacyPrivate,
    name: name || null,
    totals: {
      sessions: totals.sessions,
      turns: totals.turns,
      userTurns: totals.userTurns,
      assistantTurns: totals.assistantTurns,
      sources: totals.sources,
    },
    activity,
    projects,
    models,
    tools,
    files: { extensions, categories },
    usage,
    metricAvailability,
    tokenSlide: {
      supported: canShowTokenSlide,
      fields: tokenFields,
      costSupported: Boolean(cost),
    },
    cost,
    personality,
    origin,
    growth,
    modelJourney,
    focus,
    topProject: projects[0] || null,
    topModel: models[0] || null,
    topTool: tools[0] || null,
    coverage,
  };
  return aggregate;
}
