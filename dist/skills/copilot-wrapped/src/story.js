import { escapeHtml, escapeScriptJson } from './privacy.js';
import { STORY_CSS } from './story-css.js';
import { storyRuntime } from './story-client.js';

export const STORY_CSP = [
  "default-src 'none'",
  "img-src data: blob:",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
  "connect-src 'none'",
  "font-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export const SLIDE_IDS = ['intro', 'volume', 'activity', 'records', 'models', 'projects', 'tools', 'peak', 'tokens', 'origin', 'growth', 'journey', 'focus', 'personality', 'summary'];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLIDE_LABELS = {
  intro: 'Intro',
  volume: 'Year in volume',
  activity: 'Activity',
  records: 'Records',
  models: 'Models',
  projects: 'Projects',
  tools: 'Tools',
  peak: 'Prime time',
  tokens: 'Tokens and cost',
  origin: 'Origin story',
  growth: 'Growth',
  journey: 'Model journey',
  focus: 'Focus',
  personality: 'Personality',
  summary: 'Summary',
};
const SOURCE_LABELS = { 'copilot-cli': 'Copilot CLI', vscode: 'VS Code' };

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const int = (value) => (finite(value) ? Math.round(value) : 0);
const list = (value) => (Array.isArray(value) ? value : []);
const esc = (value) => escapeHtml(String(value ?? ''));

export function formatInt(value) {
  if (!finite(value)) return '—';
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded));
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return sign + out;
}

export function formatTokenNumber(value) {
  if (!finite(value)) return '—';
  if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (Math.abs(value) >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  return formatInt(value);
}

export function formatDuration(ms) {
  if (!finite(ms) || ms <= 0) return '0m';
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return '<1m';
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 && days === 0) parts.push(`${minutes}m`);
  return parts.join(' ') || '0m';
}

export function formatHour(hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return '';
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${suffix}`;
}

function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), key };
}

export function formatDateKey(key, { withYear = true } = {}) {
  const p = parseDateKey(key);
  if (!p) return '—';
  return `${MONTHS_SHORT[p.m - 1]} ${p.d}${withYear ? `, ${p.y}` : ''}`;
}

function formatDateRange(startKey, endKey) {
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  if (!a || !b) return '';
  if (a.key === b.key) return formatDateKey(a.key);
  if (a.y === b.y) return `${MONTHS_SHORT[a.m - 1]} ${a.d} – ${MONTHS_SHORT[b.m - 1]} ${b.d}, ${a.y}`;
  return `${formatDateKey(a.key)} – ${formatDateKey(b.key)}`;
}

export function formatMonthKey(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return '—';
  return `${MONTHS_SHORT[Number(m[2]) - 1]} ${m[1]}`;
}

export function formatQuarterKey(key) {
  const m = /^(\d{4})-Q([1-4])$/.exec(String(key || ''));
  return m ? `Q${m[2]} ${m[1]}` : '—';
}

export function formatRatio(value) {
  return finite(value) ? value.toFixed(1) : '—';
}

export function formatMultiple(value) {
  if (!finite(value)) return '—';
  return Number.isInteger(value) ? formatInt(value) : value.toFixed(1);
}

export const FOCUS_STYLES = {
  deep: { title: 'Deep focuser', blurb: 'Most active days stayed with a single project.' },
  juggler: { title: 'Context juggler', blurb: 'A typical active day spread across several projects.' },
  balanced: { title: 'Balanced switcher', blurb: 'A mix of single-project days and multi-project days.' },
};

export function formatCostValue(cost) {
  if (!cost || !finite(cost.totalCost)) return '—';
  const currency = String(cost.currency || 'USD');
  const symbols = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹' };
  const symbol = symbols[currency];
  const amount = Math.abs(cost.totalCost);
  const digits = amount > 0 && amount < 0.01 ? 4 : 2;
  const text = cost.totalCost.toFixed(digits);
  return symbol ? `${symbol}${text}` : `${text} ${currency}`;
}

function pctWidth(count, max) {
  if (!finite(count) || !finite(max) || max <= 0 || count <= 0) return '0%';
  return `${Math.max(2, Math.min(100, (count / max) * 100)).toFixed(1)}%`;
}

function sourceLabel(source) {
  return SOURCE_LABELS[source] || 'Unknown source';
}

function eyebrow(number, title) {
  const label = number === null ? esc(title) : `${String(number).padStart(2, '0')} · ${esc(title)}`;
  return `<div class="eyebrow reveal" style="--i:0">${label}</div>`;
}

function reveal(i, extra = '') {
  return `reveal${extra ? ` ${extra}` : ''}`;
}

function rvAttr(i) {
  return `style="--i:${i}"`;
}

// ---------- heatmap & months helpers ----------

function utcDateFromKey(key) {
  const p = parseDateKey(key);
  if (!p) return null;
  return new Date(Date.UTC(p.y, p.m - 1, p.d));
}

function keyFromUtc(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function addUtcDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

function mondayOnOrBefore(date) {
  const dow = (date.getUTCDay() + 6) % 7;
  return addUtcDays(date, -dow);
}

function buildHeatmap(activity, aggregate) {
  const daily = list(activity.daily).filter((d) => parseDateKey(d && d.date));
  const turnsByKey = new Map(daily.map((d) => [d.date, int(d.turns)]));
  const maxTurns = daily.reduce((m, d) => Math.max(m, int(d.turns)), 0);
  if (daily.length === 0) return { cells: [], maxTurns: 0, label: 'No dated activity yet' };

  let rangeStart;
  let rangeEnd;
  if (aggregate.all) {
    const sorted = daily.map((d) => d.date).sort();
    rangeEnd = utcDateFromKey(sorted[sorted.length - 1]);
    let first = utcDateFromKey(sorted[0]);
    const earliest = addUtcDays(rangeEnd, -370);
    if (first < earliest) first = earliest;
    rangeStart = first;
  } else {
    const year = Number(aggregate.year);
    rangeStart = new Date(Date.UTC(year, 0, 1));
    rangeEnd = new Date(Date.UTC(year, 11, 31));
  }
  const gridStart = mondayOnOrBefore(rangeStart);
  const endDow = (rangeEnd.getUTCDay() + 6) % 7;
  const gridEnd = addUtcDays(rangeEnd, 6 - endDow);
  const cells = [];
  for (let cursor = gridStart; cursor <= gridEnd; cursor = addUtcDays(cursor, 1)) {
    if (cursor < rangeStart || cursor > rangeEnd) {
      cells.push({ empty: true });
      continue;
    }
    const key = keyFromUtc(cursor);
    const turns = turnsByKey.get(key) || 0;
    let level = 0;
    if (turns > 0 && maxTurns > 0) {
      const ratio = turns / maxTurns;
      level = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
    }
    cells.push({ empty: false, key, turns, level });
  }
  const active = daily.filter((d) => int(d.turns) > 0).length;
  return {
    cells,
    maxTurns,
    label: `${active} active days in view; darkest squares mark the busiest days, up to ${maxTurns} turns.`,
  };
}

function buildMonthSeries(activity, aggregate) {
  const monthly = new Map(list(activity.monthly).map((m) => [m.month, int(m.turns)]));
  if (!aggregate.all) {
    const year = Number(aggregate.year);
    return MONTHS_SHORT.map((label, i) => ({
      key: `${year}-${String(i + 1).padStart(2, '0')}`,
      label,
      turns: monthly.get(`${year}-${String(i + 1).padStart(2, '0')}`) || 0,
    }));
  }
  const keys = list(activity.monthly).map((m) => m.month).filter(Boolean).sort().slice(-12);
  return keys.map((key) => {
    const [y, m] = key.split('-');
    return { key, label: `'${String(y).slice(-2)}-${m}`, turns: monthly.get(key) || 0 };
  });
}

// ---------- individual slide bodies ----------

function introSlide(aggregate, state) {
  const { totals, activity, yearLabel } = state;
  const zero = int(totals.sessions) === 0;
  const nameBlock = aggregate.name
    ? `<div class="intro-name ${reveal(3)}" ${rvAttr(3)}>${esc(aggregate.name)}<span>'s year</span></div>`
    : `<div class="intro-name ${reveal(3)}" ${rvAttr(3)}>Your year with <span>Copilot</span></div>`;
  const lead = zero
    ? `No Copilot sessions found for ${esc(yearLabel)} yet. Try --all, another --year, --demo, or --diagnose to check local data discovery.`
    : `${formatInt(totals.sessions)} sessions and ${formatInt(totals.turns)} turns, read locally from your machine. Nothing was uploaded.`;
  const synth = aggregate.synthetic
    ? `<div class="synth-banner ${reveal(6)}" ${rvAttr(6)}>${esc(aggregate.syntheticLabel || 'Synthetic demo data — not real activity')}</div>`
    : '';
  const glyphs = `<div class="floating-glyphs" aria-hidden="true"><span>{ }</span><span>&lt;/&gt;</span><span>✦</span><span>→</span></div>`;
  return `${glyphs}
    <div class="content intro-content">
      <div class="pill accent intro-pill ${reveal(0)}" ${rvAttr(0)}>Local-only year in review</div>
      <div class="intro-title">
        <div class="h1 outline ${reveal(1)}" ${rvAttr(1)}>Copilot</div>
        <div class="h1 grad ${reveal(2)}" ${rvAttr(2)}>Wrapped</div>
      </div>
      <div class="year-lockup ${reveal(3)}" ${rvAttr(3)}>
        <div class="year-label">${esc(yearLabel)}</div>
        <div class="year-sub">${aggregate.all ? 'All-time<br>edition' : 'Year in<br>review'}</div>
      </div>
      ${nameBlock}
      <p class="lead intro-lead ${reveal(4)}" ${rvAttr(4)}>${lead}</p>
      ${synth}
      <div class="intro-pills ${reveal(5)}" ${rvAttr(5)}>
        <span class="pill">Read locally</span>
        <span class="pill">No cloud</span>
        <span class="pill">No tracking</span>
      </div>
      <div class="intro-hint ${reveal(6)}" ${rvAttr(6)}><span class="hint-arrow" aria-hidden="true">→</span><span>Tap the sides or press → to begin</span></div>
    </div>`;
}

function volumeSlide(aggregate, state) {
  const { totals, coverage, yearLabel } = state;
  const cli = totals.sources?.copilotCli || {};
  const vs = totals.sources?.vscode || {};
  const sessions = int(totals.sessions);
  const cliSessions = int(cli.sessions);
  const vsSessions = int(vs.sessions);
  const cliShare = sessions > 0 ? Math.round((cliSessions / sessions) * 100) : 0;
  const vsShare = sessions > 0 ? 100 - cliShare : 0;
  const filters = coverage.filters || {};
  let callout = '';
  if (int(filters.yearExcluded) > 0) {
    callout += `<div class="callout ${reveal(4)}" ${rvAttr(4)}><span class="callout-mark">!</span><span>${formatInt(filters.yearExcluded)} sessions fall outside ${esc(yearLabel)} and are excluded. Use --all or choose a different year to include them.</span></div>`;
  }
  if (int(filters.undatedExcluded) > 0) {
    callout += `<div class="callout ${reveal(4)}" ${rvAttr(4)}><span class="callout-mark">!</span><span>${formatInt(filters.undatedExcluded)} undated sessions could not be placed in a year, so they are left out rather than guessed.</span></div>`;
  }
  const copy =
    sessions === 0
      ? `<p class="lead ${reveal(1)}" ${rvAttr(1)}>No sessions were found for this selection. Try <b>--all</b>, another <b>--year</b>, or run <b>--diagnose</b> to see which roots were discovered.</p>`
      : `<h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>A year of <span class="txt-accent">building out loud.</span></h2>`;
  return `<div class="content">
      ${eyebrow(1, 'Year in volume')}
      ${copy}
      <div class="hero-volume">
        <div class="card vol-card ${reveal(2)}" ${rvAttr(2)}>
          <div class="vol-label">Sessions</div>
          <div class="vol-num" data-fit>${formatInt(sessions)}</div>
          <div class="vol-sub">${formatInt(state.activity.activeDays)} active days</div>
        </div>
        <div class="card vol-card ${reveal(2, 'pop')}" ${rvAttr(3)}>
          <div class="vol-label">Turns</div>
          <div class="vol-num small" data-fit>${formatInt(totals.turns)}</div>
          <div class="vol-sub">${formatInt(totals.userTurns)} you · ${formatInt(totals.assistantTurns)} Copilot</div>
        </div>
      </div>
      <div class="source-grid">
        <div class="card source-card cli ${reveal(3)}" ${rvAttr(4)}>
          <div class="source-name"><span class="source-dot"></span>GitHub Copilot CLI</div>
          <div class="source-big"><b data-fit>${formatInt(cliSessions)}</b><span>sessions</span></div>
          <div class="source-meta">${formatInt(cli.turns)} turns · ${formatInt(cli.userTurns)} yours</div>
          <div class="bar"><i style="--w:${sessions > 0 ? cliShare : 0}%"></i></div>
        </div>
        <div class="card source-card vs ${reveal(3)}" ${rvAttr(4)}>
          <div class="source-name"><span class="source-dot"></span>VS Code Copilot Chat</div>
          <div class="source-big"><b data-fit>${formatInt(vsSessions)}</b><span>sessions</span></div>
          <div class="source-meta">${formatInt(vs.turns)} turns · ${formatInt(vs.userTurns)} yours</div>
          <div class="bar"><i style="--w:${sessions > 0 ? vsShare : 0}%"></i></div>
        </div>
      </div>
      <div class="card split-card ${reveal(4)}" ${rvAttr(5)}>
        <div class="split-bar" role="img" aria-label="${sessions > 0 ? `Copilot CLI ${cliShare} percent, VS Code ${vsShare} percent` : 'No sessions split yet'}">
          <span class="sb-seg sb-cli" style="width:${cliShare}%"></span>
          <span class="sb-seg sb-vs" style="width:${vsShare}%"></span>
        </div>
        <div class="split-legend"><span><b>${cliShare}%</b> Copilot CLI</span><span><b>${vsShare}%</b> VS Code</span></div>
      </div>
      ${callout}
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Source split is by sessions. CLI and VS Code sessions are never merged just because they look alike.</p>
    </div>`;
}

function activitySlide(aggregate, state) {
  const { activity } = state;
  const heat = buildHeatmap(activity, aggregate);
  const months = buildMonthSeries(activity, aggregate);
  const maxMonth = months.reduce((m, x) => Math.max(m, x.turns), 0);
  const heatCells = heat.cells
    .map((c) =>
      c.empty
        ? '<span class="hc empty"></span>'
        : `<span class="hc lv${c.level}" title="${esc(c.key)}: ${formatInt(c.turns)} turns"></span>`
    )
    .join('');
  const monthBars = months
    .map((m, i) => {
      const h = m.turns > 0 && maxMonth > 0 ? Math.max(5, Math.round((m.turns / maxMonth) * 100)) : 0;
      return `<div class="mbar ${m.turns === 0 ? 'zero' : ''}" style="--i:${i}" title="${esc(m.key)}: ${formatInt(m.turns)} turns"><span class="mbar-val">${m.turns > 0 ? formatInt(m.turns) : ''}</span><div class="mbar-track"><i style="--h:${h}%"></i></div><span class="mbar-label">${esc(m.label)}</span></div>`;
    })
    .join('');
  const monthsTitle = aggregate.all ? 'Last 12 months on record' : `By month · ${esc(state.yearLabel)}`;
  return `<div class="content">
      ${eyebrow(2, 'Activity')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>Your always-on <span class="txt-accent">cadence.</span></h2>
      <div class="activity-top">
        <div class="card time-card ${reveal(2)}" ${rvAttr(2)}>
          <div class="card-label">Estimated active time</div>
          <div class="time-big" data-fit>${formatDuration(activity.estimatedActiveMs)}</div>
          <div class="card-note">Joining activity timestamps and capping idle gaps at 10 minutes. This is an estimate, not a stopwatch.</div>
        </div>
        <div class="card mini-card ${reveal(2, 'pop')}" ${rvAttr(3)}>
          <div class="card-label">Active days</div>
          <div class="mini-big" data-fit>${formatInt(activity.activeDays)}</div>
          <div class="mini-label">days with at least one turn</div>
        </div>
      </div>
      <div class="card heat-card ${reveal(3)}" ${rvAttr(4)}>
        <div class="card-head"><span>Activity heatmap</span><span class="muted">${heat.maxTurns > 0 ? `peak ${formatInt(heat.maxTurns)} turns/day` : 'no dated turns'}</span></div>
        ${heat.cells.length > 0 ? `<div class="heatmap" role="img" aria-label="${esc(heat.label)}">${heatCells}</div>` : `<div class="empty-note">No dated turns recorded for this period.</div>`}
        <div class="heat-legend" aria-hidden="true"><span>Less</span><i class="hc"></i><i class="hc lv1"></i><i class="hc lv2"></i><i class="hc lv3"></i><i class="hc lv4"></i><span>More</span></div>
      </div>
      <div class="card months-card ${reveal(4)}" ${rvAttr(5)}>
        <div class="card-head"><span>${monthsTitle}</span><span class="muted">turns per month</span></div>
        ${months.length > 0 ? `<div class="months" role="img" aria-label="Turns per month">${monthBars}</div>` : `<div class="empty-note">No monthly activity to chart yet.</div>`}
      </div>
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Dates and hours use the local time zone of the machine that ran Copilot Wrapped.</p>
    </div>`;
}

function recordsSlide(aggregate, state) {
  const { activity } = state;
  const streak = activity.longestStreak || { days: 0, start: null, end: null };
  const busy = activity.busiestDay;
  const mar = activity.marathonSession;
  const streakDays = int(streak.days);
  const streakMeta = streakDays > 0 ? formatDateRange(streak.start, streak.end) : 'No activity streak yet';
  const busyMeta = busy ? formatDateKey(busy.date) : 'No dated turns yet';
  const marathon = mar
    ? `<div class="marathon-num" data-fit>${formatInt(mar.turns)}<span>turns</span></div>
       <div class="marathon-meta">${formatDuration(mar.estimatedActiveMs)} estimated active · ${formatDuration(mar.durationMs)} tracked span</div>
       <div class="marathon-sub">Source: ${esc(sourceLabel(mar.source))}${list(mar.models).length ? ` · Models: ${esc(list(mar.models).join(', '))}` : ' · No model names recorded'}</div>`
    : `<div class="marathon-meta">No timestamped sessions are available yet.</div><div class="marathon-sub">A marathon session appears once local logs include timestamped turns.</div>`;
  return `<div class="content">
      ${eyebrow(3, 'Records')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>The days you <span class="txt-accent">went all in.</span></h2>
      <div class="record-grid">
        <div class="card record ${reveal(2)}" ${rvAttr(2)}>
          <div class="record-k">Longest streak</div>
          <div class="record-v"><span class="record-num accent" data-fit>${formatInt(streakDays)}</span><span class="record-unit">${streakDays === 1 ? 'day' : 'days'}</span></div>
          <div class="record-meta">${esc(streakMeta)}</div>
        </div>
        <div class="card record ${reveal(2, 'pop')}" ${rvAttr(3)}>
          <div class="record-k">Biggest day</div>
          <div class="record-v"><span class="record-num" data-fit>${busy ? formatInt(busy.turns) : '—'}</span><span class="record-unit">turns</span></div>
          <div class="record-meta">${esc(busyMeta)}</div>
        </div>
      </div>
      <div class="card record-marathon ${reveal(3)}" ${rvAttr(4)}>
        <div class="record-k">Marathon session</div>
        ${marathon}
      </div>
      <p class="note-line ${reveal(4)}" ${rvAttr(5)}>Tracked span runs from the first to the last timestamp in the session. Estimated active time caps idle gaps at 10 minutes.</p>
    </div>`;
}

function lineupSlide(aggregate, state, kind) {
  const isModels = kind === 'models';
  const isProjects = kind === 'projects';
  const items = isModels ? list(aggregate.models) : list(aggregate.projects);
  const eyebrowNo = isModels ? 4 : 5;
  const title = isModels ? 'Who did the <span class="txt-accent">heavy lifting.</span>' : 'Where the work <span class="txt-accent">happened.</span>';
  const label = isModels ? 'Models' : 'Projects';
  if (items.length === 0) {
    const emptyTitle = isModels ? 'No model names were recorded for this period.' : 'No workspace attribution was recorded for this period.';
    const emptyNote = isModels
      ? 'Some new or partial session formats omit model attribution. Unknown values are shown as unavailable, never invented.'
      : 'Projects come from local working-directory and workspace metadata. Folderless chats are labeled Folderless.';
    return `<div class="content">
        ${eyebrow(eyebrowNo, label)}
        <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>${title}</h2>
        <div class="card ${reveal(2)}" ${rvAttr(2)} style="padding:44px 40px;display:flex;flex-direction:column;gap:18px">
          <div class="empty-note">${emptyTitle}</div>
          <p class="card-note">${emptyNote}</p>
        </div>
      </div>`;
  }
  const top = items[0];
  const maxMetric = items.reduce((m, it) => Math.max(m, int(it.turns)), 0);
  const maxSessions = items.reduce((m, it) => Math.max(m, int(it.sessions)), 0);
  let hero;
  if (isModels) {
    hero = `<div class="card hero-model ${reveal(2)}" ${rvAttr(2)}>
        <div class="card-label">Top model</div>
        <div class="hero-big-name grad${String(top.name || '').length > 20 ? ' md' : ''}">${esc(top.name)}</div>
        <div class="hero-meta"><b>${formatInt(top.turns)}</b> turns · <b>${formatInt(top.sessions)}</b> sessions</div>
      </div>`;
  } else {
    hero = `<div class="card hero-model ${reveal(2)}" ${rvAttr(2)}>
        <div class="card-label">Top project${aggregate.privacyPrivate ? ' · private alias' : ''}</div>
        <div class="hero-big-name${String(top.displayName || '').length > 16 ? ' md' : ''}">${esc(top.displayName)}</div>
        <div class="hero-meta"><b>${formatInt(top.sessions)}</b> sessions · <b>${formatInt(top.turns)}</b> turns · <b>${formatDuration(top.estimatedActiveMs)}</b> estimated active</div>
      </div>`;
  }
  const rows = items
    .slice(1, 7)
    .map((it, i) => {
      const name = isModels ? it.name : it.displayName;
      const metric = isModels ? int(it.turns) : int(it.sessions);
      const max = isModels ? maxMetric : maxSessions;
      const value = isModels ? `${formatInt(it.turns)}<small>turns</small>` : `${formatInt(it.sessions)}<small>sessions</small>`;
      const barWidth = pctWidth(metric, max);
      const sub = isModels
        ? `<span class="lineup-val">${formatInt(it.turns)}<small>turns · ${formatInt(it.sessions)} sessions</small></span>`
        : `<span class="lineup-val">${formatInt(it.sessions)}<small>sessions · ${formatInt(it.turns)} turns</small></span>`;
      return `<div class="lineup-row ${reveal(3 + Math.min(i, 4))}" style="--i:${4 + i};--i2:${i}">
          <span class="lineup-name">${esc(name)}</span>
          ${sub}
          <div class="bar"><i style="--w:${barWidth}"></i></div>
        </div>`;
    })
    .join('');
  const remaining = Math.max(0, items.length - 7);
  const more = remaining > 0 ? `<div class="lineup-more">+ ${formatInt(remaining)} more ${isModels ? 'models' : 'projects'} tracked</div>` : '';
  const footerNote = isModels
    ? 'Model attribution appears only where local logs recorded it. Lineup bars count attributed assistant turns.'
    : aggregate.privacyPrivate
      ? 'Private mode: project names are replaced with stable Project A/B/C aliases. Paths are never included.'
      : 'Project names come from local workspace metadata. Only workspace-level names appear here — never full paths.';
  return `<div class="content">
      ${eyebrow(eyebrowNo, label)}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>${title}</h2>
      ${hero}
      <div class="card lineup-card ${reveal(3)}" ${rvAttr(3)}>
        <div class="lineup-title"><span>${isModels ? 'Model lineup' : 'Project leaderboard'}</span><span class="muted">${isModels ? 'turns · sessions' : 'sessions · turns'}</span></div>
        ${rows ? `<div class="lineup">${rows}</div>` : `<div class="lineup-more">Only one ${isModels ? 'model' : 'project'} recorded so far.</div>`}
        ${more}
      </div>
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>${footerNote}</p>
    </div>`;
}

function toolsOutcomeText(tool) {
  const parts = [];
  if (finite(tool.success)) parts.push(`${formatInt(tool.success)} success`);
  if (finite(tool.failure)) parts.push(`${formatInt(tool.failure)} failure${int(tool.failure) === 1 ? '' : 's'}`);
  return parts.length > 0 ? `${parts.join(' · ')} recorded` : 'Outcomes not recorded';
}

function toolsSlide(aggregate, state) {
  const tools = list(aggregate.tools);
  const files = aggregate.files || { extensions: [], categories: [] };
  const exts = list(files.extensions).slice(0, 8);
  const cats = list(files.categories).slice(0, 6);
  const filesCard =
    exts.length > 0 || cats.length > 0
      ? `<div class="card files-card ${reveal(4)}" ${rvAttr(4)}>
          <div class="card-head"><span>Files touched</span><span class="muted">by extension only · no paths</span></div>
          <div class="files-chips">
            ${exts.map((x) => `<span class="chip mono">.${esc(String(x.extension).replace(/^\./, ''))}<b>${formatInt(x.count)}</b></span>`).join('')}
            ${cats.map((c) => `<span class="chip">${esc(c.category)}<b>${formatInt(c.count)}</b></span>`).join('')}
          </div>
        </div>`
      : '';
  if (tools.length === 0) {
    return `<div class="content">
        ${eyebrow(6, 'Tools')}
        <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>The tools you <span class="txt-accent">reached for.</span></h2>
        <div class="card ${reveal(2)}" ${rvAttr(2)} style="padding:44px 40px;display:flex;flex-direction:column;gap:18px">
          <div class="empty-note">No tool calls were recorded in this period.</div>
          <p class="card-note">Tool names and outcomes appear only when local session logs explicitly include them.</p>
        </div>
        ${filesCard}
      </div>`;
  }
  const top = tools[0];
  const topOutcome = toolsOutcomeText(top);
  const topClass = finite(top.failure) && top.failure > 0 ? 'tool-outcome fail' : 'tool-outcome ok';
  const rest = tools.slice(1, 6);
  const maxCount = tools.reduce((m, t) => Math.max(m, int(t.count)), 0);
  const rows = rest
    .map((t, i) => {
      const fail = finite(t.failure) && t.failure > 0;
      const ok = finite(t.success) && t.success > 0;
      return `<div class="lineup-row ${reveal(3 + Math.min(i, 3))}" style="--i:${4 + i}">
          <span class="lineup-name">${esc(t.name)}</span>
          <span class="lineup-val">${formatInt(t.count)}<small>calls · <span class="tool-row-outcome ${fail ? 'fail' : ok ? 'ok' : ''}">${esc(toolsOutcomeText(t))}</span></small></span>
          <div class="bar"><i style="--w:${pctWidth(t.count, maxCount)}"></i></div>
        </div>`;
    })
    .join('');
  const remaining = Math.max(0, tools.length - 6);
  return `<div class="content">
      ${eyebrow(6, 'Tools')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>The tools you <span class="txt-accent">reached for.</span></h2>
      <div class="card tools-hero ${reveal(2)}" ${rvAttr(2)}>
        <div class="card-label">Most-used tool</div>
        <div class="hero-big-name grad${String(top.name || '').length > 18 ? ' md' : ''}">${esc(top.name)}</div>
        <div class="${topClass}">${formatInt(top.count)} calls · ${esc(topOutcome)}</div>
      </div>
      <div class="card lineup-card ${reveal(3)}" ${rvAttr(3)}>
        <div class="lineup-title"><span>Toolbox leaderboard</span><span class="muted">calls</span></div>
        ${rows ? `<div class="lineup">${rows}</div>` : `<div class="lineup-more">Only one tool recorded so far.</div>`}
        ${remaining > 0 ? `<div class="lineup-more">+ ${formatInt(remaining)} more tools tracked</div>` : ''}
      </div>
      ${filesCard}
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Success and failure counts appear only where the source explicitly recorded an outcome; missing outcomes are not treated as successes.</p>
    </div>`;
}

function peakSlide(aggregate, state) {
  const { activity } = state;
  const rawHours = list(activity.hours);
  const hours = Array.from({ length: 24 }, (_, i) => (finite(rawHours[i]) ? rawHours[i] : 0));
  const maxHour = hours.reduce((m, x) => Math.max(m, x), 0);
  const peak = activity.primeHour && Number.isInteger(activity.primeHour.hour) ? activity.primeHour.hour : null;
  const ticks = hours
    .map((turns, h) => {
      const len = turns > 0 && maxHour > 0 ? 20 + Math.round((turns / maxHour) * 100) : 8;
      const cls = h === peak ? 'tick peak' : turns > 0 ? 'tick on' : 'tick';
      return `<span class="${cls}" style="--deg:${h * 15}deg;--len:${len}px;--i:${h}" title="${esc(formatHour(h))}: ${formatInt(turns)} turns"><i></i></span>`;
    })
    .join('');
  const center =
    peak !== null && activity.primeHour
      ? `<div class="clock-cap">Peak hour</div><div class="clock-time">${esc(formatHour(peak))}</div><div class="clock-sub">${formatInt(activity.primeHour.turns)} turns</div>`
      : `<div class="clock-cap">Prime time</div><div class="clock-time small">No timed turns</div><div class="clock-sub">Hourly timestamps unavailable</div>`;
  const clockAria =
    peak !== null
      ? `24-hour activity clock. Busiest hour is ${formatHour(peak)} with ${formatInt(activity.primeHour?.turns)} turns.`
      : '24-hour activity clock with no hourly timestamps recorded.';
  const weekdays = WEEKDAYS.map((name, i) => {
    const found = list(activity.weekdays).find((w) => w && int(w.index) === i);
    return { name, index: i, turns: found ? int(found.turns) : 0 };
  });
  const maxDay = weekdays.reduce((m, w) => Math.max(m, w.turns), 0);
  const busyIndex = activity.busiestWeekday && Number.isInteger(activity.busiestWeekday.index) ? activity.busiestWeekday.index : weekdays.findIndex((w) => w.turns === maxDay && maxDay > 0);
  const busyName = busyIndex >= 0 ? (weekdays[busyIndex]?.name || (activity.busiestWeekday?.weekday ?? '')) : '';
  const dayBars = weekdays
    .map((w, i) => {
      const h = maxDay > 0 && w.turns > 0 ? Math.max(10, Math.round((w.turns / maxDay) * 120)) : 4;
      const busy = i === busyIndex && maxDay > 0;
      return `<div class="wd ${busy ? 'busy' : ''}" style="--i:${i}" title="${esc(w.name)}: ${formatInt(w.turns)} turns"><span class="wd-val">${w.turns > 0 ? formatInt(w.turns) : ''}</span><div class="wd-bar" style="--h:${h}px"></div><span class="wd-name">${esc(w.name)}</span></div>`;
    })
    .join('');
  return `<div class="content">
      ${eyebrow(7, 'Prime time')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>When your <span class="txt-accent">best ideas</span> clock in.</h2>
      <div class="clock-wrap ${reveal(2)}" ${rvAttr(2)}>
        <div class="clock" role="img" aria-label="${esc(clockAria)}">
          <span class="clock-glow" aria-hidden="true"></span>
          <span class="clock-ring" aria-hidden="true"></span>
          <span class="clock-cardinal n" aria-hidden="true">12a</span>
          <span class="clock-cardinal e" aria-hidden="true">6a</span>
          <span class="clock-cardinal s" aria-hidden="true">12p</span>
          <span class="clock-cardinal w" aria-hidden="true">6p</span>
          ${ticks}
          <div class="clock-center">${center}</div>
        </div>
      </div>
      <div class="card weekday-card ${reveal(3)}" ${rvAttr(3)}>
        <div class="weekday-head"><span>Busiest weekday</span><span>${busyName ? esc(busyName) : 'No weekday data'}</span></div>
        <div class="weekday-bars" role="img" aria-label="${busyName ? `Busiest weekday is ${esc(busyName)}` : 'No weekday activity recorded'}">${dayBars}</div>
      </div>
      <p class="note-line ${reveal(4)}" ${rvAttr(4)}>Local time on the machine that generated this story. Timestamps are never rounded into a different hour just to fill the clock.</p>
    </div>`;
}

function tokensSlide(aggregate, state) {
  const { tokenSlide, cost, aggregate: _a } = state;
  const usage = state.usage;
  const availability = state.metricAvailability;
  const stepNo = state.tokensStepNo;
  const currencyDigits = cost ? formatCostValue(cost) : '';
  const hero = cost
    ? `<div class="card cost-card ${reveal(2)}" ${rvAttr(2)}>
        <div class="card-label">Estimated cost</div>
        <div class="cost-big" data-fit>${esc(currencyDigits)}</div>
        <div class="card-note">Local price table ${esc(String(cost.priceTableVersion || 'unversioned'))} · ${esc(String(cost.currency || 'USD'))} · estimated from token counters, not a bill.</div>
      </div>`
    : `<div class="callout ${reveal(2)}" ${rvAttr(2)}><span class="callout-mark">i</span><span>Cost omitted: a complete local price table and complete input and output counters are both required. Unsupported cost is never guessed.</span></div>`;
  const tokenLabels = {
    input: 'Input tokens',
    output: 'Output tokens',
    cacheRead: 'Cache reads',
    cacheWrite: 'Cache writes',
    reasoning: 'Reasoning tokens',
  };
  const cards = list(tokenSlide.fields)
    .filter((field) => tokenLabels[field])
    .map((field, i) => {
      const avail = availability[field] || 'unavailable';
      if (avail === 'unavailable') return '';
      const badgeClass = avail === 'available' ? 'recorded' : 'partial';
      const badgeText = avail === 'available' ? 'Recorded' : 'Partial';
      return `<div class="card token-card ${reveal(3)}" ${rvAttr(3 + Math.min(i, 5))}>
          <div class="token-label">${esc(tokenLabels[field])}</div>
          <div class="token-value">${formatTokenNumber(usage[field])}</div>
          <div class="token-foot"><span class="token-unit">tokens</span><span class="pill ${badgeClass}">${badgeText}</span></div>
        </div>`;
    })
    .join('');
  let requestsCard = '';
  const reqAvail = availability.requestCount || 'unavailable';
  if (reqAvail !== 'unavailable' && finite(usage.requestCount)) {
    requestsCard = `<div class="card token-card ${reveal(3)}" ${rvAttr(8)}>
        <div class="token-label">API requests</div>
        <div class="token-value">${formatTokenNumber(usage.requestCount)}</div>
        <div class="token-foot"><span class="token-unit">requests recorded</span><span class="pill ${reqAvail === 'available' ? 'recorded' : 'partial'}">${reqAvail === 'available' ? 'Recorded' : 'Partial'}</span></div>
      </div>`;
  }
  return `<div class="content">
      ${eyebrow(stepNo, 'Tokens & cost')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>The tokens that <span class="txt-accent">added up.</span></h2>
      ${hero}
      <div class="token-grid">${cards}${requestsCard}</div>
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Only counters actually recorded in local logs are shown. “Partial” means some sessions did not record that field; missing values are never treated as zero.</p>
    </div>`;
}

function originSlide(aggregate, state) {
  const o = aggregate.origin;
  const facts = [];
  if (o.sourceLabel) facts.push(['Where', esc(o.sourceLabel)]);
  if (o.projectDisplayName) facts.push([aggregate.privacyPrivate ? 'Project · private alias' : 'Project', esc(o.projectDisplayName)]);
  if (list(o.models).length) facts.push([list(o.models).length === 1 ? 'Model' : 'Models', esc(list(o.models).join(', '))]);
  const factRows = facts
    .map(([k, v], i) => `<div class="fact-row ${reveal(3)}" ${rvAttr(4 + i)}><span class="fact-k">${k}</span><span class="fact-v">${v}</span></div>`)
    .join('');
  const days = finite(o.daysSince)
    ? `<div class="card record ${reveal(3, 'pop')}" ${rvAttr(3)}>
        <div class="record-k">Since then</div>
        <div class="record-v"><span class="record-num accent" data-fit>${formatInt(o.daysSince)}</span><span class="record-unit">${int(o.daysSince) === 1 ? 'day' : 'days'}</span></div>
        <div class="record-meta">from your first recorded session ${o.daysSinceRef === 'lastActive' ? 'to your latest one' : 'to the day this story was made'}</div>
      </div>`
    : '';
  return `<div class="content">
      ${eyebrow(state.stepNos.origin, 'Origin story')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>Where it all <span class="txt-accent">began.</span></h2>
      <div class="card hero-model ${reveal(2)}" ${rvAttr(2)}>
        <div class="card-label">First recorded session</div>
        <div class="hero-big-name grad">${esc(formatDateKey(o.date))}</div>
      </div>
      ${days}
      ${factRows ? `<div class="card fact-card ${reveal(3)}" ${rvAttr(4)}>${factRows}</div>` : ''}
      <p class="note-line ${reveal(5)}" ${rvAttr(7)}>The earliest dated session in view. Only details your local logs recorded are shown; anything missing is left out, not guessed.</p>
    </div>`;
}

function growthSlide(aggregate, state) {
  const g = aggregate.growth;
  return `<div class="content">
      ${eyebrow(state.stepNos.growth, 'Growth')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>From first steps to <span class="txt-accent">full stride.</span></h2>
      <div class="record-grid">
        <div class="card record ${reveal(2)}" ${rvAttr(2)}>
          <div class="record-k">Then</div>
          <div class="record-meta">${esc(formatMonthKey(g.firstMonth))} · first active month</div>
          <div class="record-v"><span class="record-num" data-fit>${formatInt(g.firstTurns)}</span><span class="record-unit">turns</span></div>
        </div>
        <div class="card record ${reveal(2, 'pop')}" ${rvAttr(3)}>
          <div class="record-k">Peak</div>
          <div class="record-meta">${esc(formatMonthKey(g.peakMonth))} · busiest month</div>
          <div class="record-v"><span class="record-num accent" data-fit>${formatInt(g.peakTurns)}</span><span class="record-unit">turns</span></div>
        </div>
      </div>
      <div class="card growth-card ${reveal(3, 'pop')}" ${rvAttr(4)}>
        <div class="card-label">Growth multiple</div>
        <div class="growth-v"><span class="growth-num" data-fit>${esc(formatMultiple(g.multiple))}×</span></div>
        <div class="hero-meta">more turns in your peak month than in your first</div>
      </div>
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Compares your first active month with your busiest one across ${formatInt(g.activeMonths)} active months on record. Months with no turns are not counted.</p>
    </div>`;
}

function journeySlide(aggregate, state) {
  const mj = aggregate.modelJourney;
  const models = list(mj.models);
  const dayNo = (key) => {
    const d = utcDateFromKey(key);
    return d ? Math.floor(d.getTime() / 86400000) : 0;
  };
  const min = models.reduce((m, x) => Math.min(m, dayNo(x.firstSeen)), Infinity);
  const max = models.reduce((m, x) => Math.max(m, dayNo(x.lastSeen)), -Infinity);
  const span = max - min;
  const rows = models
    .map((m, i) => {
      const left = span > 0 ? ((dayNo(m.firstSeen) - min) / span) * 100 : 0;
      const width = span > 0 ? Math.max(2, ((dayNo(m.lastSeen) - dayNo(m.firstSeen)) / span) * 100) : 100;
      const range = m.firstSeen === m.lastSeen ? formatDateKey(m.firstSeen) : formatDateRange(m.firstSeen, m.lastSeen);
      return `<div class="journey-row ${reveal(3 + Math.min(i, 3))}" style="--i:${4 + i}">
          <div class="journey-head"><span class="lineup-name">${esc(m.name)}</span><span class="lineup-val">${formatInt(m.turns)}<small>turns</small></span></div>
          <div class="journey-track"><i style="left:${Math.min(98, left).toFixed(1)}%;width:${Math.min(100 - Math.min(98, left), width).toFixed(1)}%"></i></div>
          <span class="lineup-sub">${esc(range)}</span>
        </div>`;
    })
    .join('');
  const quarters = list(mj.quarters).slice(-4);
  const qCells = quarters
    .map((q) => `<div class="quarter-cell"><span class="quarter-k">${esc(formatQuarterKey(q.quarter))}</span><span class="quarter-v">${esc(q.model)}</span>${finite(q.share) ? `<span class="quarter-s">${Math.round(q.share * 100)}% of attributed turns</span>` : ''}</div>`)
    .join('');
  const more = int(mj.totalModels) > models.length ? ` · top ${models.length} of ${formatInt(mj.totalModels)} by turns` : '';
  return `<div class="content">
      ${eyebrow(state.stepNos.journey, 'Model journey')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>Your <span class="txt-accent">model journey.</span></h2>
      <div class="card lineup-card fit ${reveal(2)}" ${rvAttr(2)}>
        <div class="lineup-title"><span>First seen → last seen</span><span class="muted">${esc(`by first use${more}`)}</span></div>
        <div class="journey">${rows}</div>
      </div>
      ${qCells ? `<div class="card quarter-card ${reveal(4)}" ${rvAttr(5)}><div class="lineup-title"><span>Leading model by quarter</span></div><div class="quarter-grid">${qCells}</div></div>` : ''}
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Based only on sessions where local logs recorded a model name. Dates use each session's start and end.</p>
    </div>`;
}

function focusSlide(aggregate, state) {
  const f = aggregate.focus;
  const style = FOCUS_STYLES[f.style] || FOCUS_STYLES.balanced;
  const busy = f.mostSwitchedDay;
  return `<div class="content">
      ${eyebrow(state.stepNos.focus, 'Focus')}
      <h2 class="h2 ${reveal(1)}" ${rvAttr(1)}>Deep focus or <span class="txt-accent">juggling act?</span></h2>
      <div class="card hero-model ${reveal(2, 'pop')}" ${rvAttr(2)}>
        <div class="card-label">Your style</div>
        <div class="hero-big-name grad">${esc(style.title)}</div>
        <div class="hero-meta">${esc(style.blurb)}</div>
      </div>
      <div class="record-grid">
        <div class="card record ${reveal(3)}" ${rvAttr(3)}>
          <div class="record-k">Projects per day</div>
          <div class="record-v"><span class="record-num accent" data-fit>${esc(formatRatio(f.avgProjectsPerDay))}</span><span class="record-unit">avg</span></div>
          <div class="record-meta">across ${formatInt(f.activeDays)} active ${int(f.activeDays) === 1 ? 'day' : 'days'} · ${formatInt(f.distinctProjects)} ${int(f.distinctProjects) === 1 ? 'project' : 'projects'} in all</div>
        </div>
        <div class="card record ${reveal(3, 'pop')}" ${rvAttr(4)}>
          <div class="record-k">Single-project days</div>
          <div class="record-v"><span class="record-num" data-fit>${formatInt(f.singleProjectShare)}%</span></div>
          <div class="record-meta">${formatInt(f.singleProjectDays)} of ${formatInt(f.activeDays)} days on just one project</div>
        </div>
      </div>
      <div class="card record ${reveal(4)}" ${rvAttr(5)}>
        <div class="record-k">Most context-switched day</div>
        <div class="record-v"><span class="record-num" data-fit>${formatInt(busy.projects)}</span><span class="record-unit">${int(busy.projects) === 1 ? 'project' : 'projects'}</span></div>
        <div class="record-meta">${esc(formatDateKey(busy.date))}</div>
      </div>
      <p class="note-line ${reveal(5)}" ${rvAttr(6)}>Distinct attributed projects per day, by session start. Folderless and unattributed chats are left out of switching counts.</p>
    </div>`;
}

function personalitySlide(aggregate, state) {
  const p = state.personality;
  const labels = p.labels || {};
  const timeLabel = labels.time || '';
  const sourceLabelText = labels.source || '';
  const titleBlock =
    timeLabel || sourceLabelText
      ? `<h2 class="persona-title"><span class="pt-time">${esc(timeLabel)}</span><span class="pt-source">${esc(sourceLabelText)}</span></h2>`
      : `<h2 class="persona-title"><span class="pt-source">${esc(p.title || 'The Local Builder')}</span></h2>`;
  const toolsLabel = labels.tools ? `<span class="trait">${esc(labels.tools)} instincts</span>` : '';
  const traits = list(p.traits)
    .map((t) => `<span class="trait">${esc(t)}</span>`)
    .join('');
  return `<div class="content">
      ${eyebrow(state.personalityStepNo, 'Your Copilot personality')}
      <div class="card persona-card ${reveal(1, 'pop')}" ${rvAttr(1)}>
        <div class="persona-glow" aria-hidden="true"></div>
        <div class="persona-kicker">You are…</div>
        ${titleBlock}
        <p class="persona-blurb">${esc(p.blurb || 'Your Copilot story is still being written.')}</p>
        <div class="traits">${toolsLabel}${traits}</div>
      </div>
      <p class="fineprint ${reveal(2)}" ${rvAttr(2)}>Deterministic and rule-based: this reading is built only from the aggregates in this story, with no AI model asked to guess who you are. In private mode the same traits are computed from aliases and counts, never names.</p>
    </div>`;
}

function summarySlide(aggregate, state) {
  const { totals, activity, personality, yearLabel, cost, tokenSlide } = state;
  const topModel = aggregate.topModel;
  const topTool = aggregate.topTool;
  const primeHour = activity.primeHour;
  const busyWeekday = activity.busiestWeekday;
  const primeText = primeHour && Number.isInteger(primeHour.hour) ? `${formatHour(primeHour.hour)}${busyWeekday && busyWeekday.weekday ? ` · ${busyWeekday.weekday}` : ''}` : 'Not recorded';
  const personaTitle = personality.title || '';
  const personaLine = personaTitle
    ? `<div class="share-persona"><small>Copilot personality</small>${esc(personaTitle)}</div>`
    : '';
  const syntheticBadge = aggregate.synthetic
    ? `<div class="share-synth">${esc(aggregate.syntheticLabel || 'Synthetic demo data — not real activity')}</div>`
    : '';
  const nameBlock = aggregate.name || 'My year with Copilot';
  return `<div class="content summary-content">
      ${eyebrow(null, 'Your wrap-up')}
      <div class="share-card ${reveal(1, 'pop')}" ${rvAttr(1)} data-share-card>
        <div class="share-top">
          <div class="brand"><span class="mark" aria-hidden="true"></span><span>Copilot Wrapped</span></div>
          <span class="pill accent">${esc(yearLabel)}</span>
        </div>
        <div class="share-name">${esc(nameBlock)}</div>
        <div class="share-sub">${formatInt(totals.sessions)} sessions · ${formatInt(totals.turns)} turns · ${formatInt(activity.activeDays)} active days</div>
        <div class="share-grid">
          <div class="share-stat"><span>Top model</span><b>${topModel && topModel.name ? esc(topModel.name) : 'Not recorded'}</b></div>
          <div class="share-stat"><span>Top tool</span><b>${topTool && topTool.name ? esc(topTool.name) : 'Not recorded'}</b></div>
          <div class="share-stat"><span>Estimated active</span><b class="accent">${formatDuration(activity.estimatedActiveMs)}</b></div>
          <div class="share-stat"><span>Prime time</span><b>${esc(primeText)}</b></div>
        </div>
        ${personaLine}
        ${syntheticBadge}
        <div class="share-foot"><span>Made locally · No cloud · No tracking</span><span>Read-only on your logs</span></div>
      </div>
      <p class="fineprint ${reveal(2)}" ${rvAttr(2)}>This share card is intentionally project-free: it never contains project names, workspace identities, file paths, prompts or responses. Use Save PNG for this slide or Share to send the image.</p>
    </div>`;
}

// ---------- descriptors / renderer ----------

export function buildSlideList(aggregate) {
  const a = aggregate || {};
  const activity = a.activity || {};
  const coverage = a.coverage || {};
  const tokenSlide = a.tokenSlide || { supported: false, fields: [], costSupported: false };
  const state = {
    aggregate: a,
    totals: a.totals || { sessions: 0, turns: 0, userTurns: 0, assistantTurns: 0, sources: {} },
    activity,
    coverage,
    tokenSlide,
    cost: a.cost || null,
    usage: a.usage || {},
    metricAvailability: a.metricAvailability || {},
    personality: a.personality || { title: '', blurb: '', traits: [], labels: {} },
    yearLabel: a.yearLabel || 'All time',
  };
  const defs = [
    { id: 'intro', accent: '#b8ff3d', accent2: '#7c5cff', render: () => introSlide(a, state) },
    { id: 'volume', accent: '#5cf2d6', accent2: '#4f7dff', render: () => volumeSlide(a, state) },
    { id: 'activity', accent: '#b8ff3d', accent2: '#22c9a5', render: () => activitySlide(a, state) },
    { id: 'records', accent: '#ffb84d', accent2: '#ff5d7a', render: () => recordsSlide(a, state) },
    { id: 'models', accent: '#9d8cff', accent2: '#5ad8ff', render: () => lineupSlide(a, state, 'models') },
    { id: 'projects', accent: '#ff7ac6', accent2: '#8f6bff', render: () => lineupSlide(a, state, 'projects') },
    { id: 'tools', accent: '#5ad8ff', accent2: '#b8ff3d', render: () => toolsSlide(a, state) },
    { id: 'peak', accent: '#ffd55c', accent2: '#ff8a5c', render: () => peakSlide(a, state) },
  ];
  if (tokenSlide.supported || a.cost) {
    defs.push({ id: 'tokens', accent: '#7cf2b0', accent2: '#4f9dff', render: () => tokensSlide(a, state) });
  }
  if (a.origin && a.origin.date) defs.push({ id: 'origin', accent: '#7cc4ff', accent2: '#b48cff', render: () => originSlide(a, state) });
  if (a.growth) defs.push({ id: 'growth', accent: '#5cf2d6', accent2: '#b8ff3d', render: () => growthSlide(a, state) });
  if (a.modelJourney && list(a.modelJourney.models).length) {
    defs.push({ id: 'journey', accent: '#5ad8ff', accent2: '#ff7ac6', render: () => journeySlide(a, state) });
  }
  if (a.focus && a.focus.mostSwitchedDay) defs.push({ id: 'focus', accent: '#ff7ac6', accent2: '#ffb84d', render: () => focusSlide(a, state) });
  defs.push(
    { id: 'personality', accent: '#ff9f6b', accent2: '#c17cff', render: () => personalitySlide(a, state) },
    { id: 'summary', accent: '#b8ff3d', accent2: '#7c5cff', render: () => summarySlide(a, state) }
  );
  // Eyebrow numbers follow slide position so they stay consecutive when
  // optional slides are omitted (intro is unnumbered at index 0).
  state.stepNos = {};
  defs.forEach((d, i) => {
    state.stepNos[d.id] = i;
  });
  state.tokensStepNo = state.stepNos.tokens;
  state.personalityStepNo = state.stepNos.personality;
  return defs.map((d) => ({
    id: d.id,
    label: SLIDE_LABELS[d.id] || d.id,
    accent: d.accent,
    accent2: d.accent2,
    body: d.render(),
  }));
}

export function renderStory(aggregate, _options = {}) {
  const a = aggregate || {};
  const yearLabel = a.yearLabel || 'All time';
  const slides = buildSlideList(a);
  const total = slides.length;
  const slideHtml = slides
    .map((s, i) => {
      const active = i === 0;
      const hidden = active ? '' : ' inert';
      return `<section class="slide${active ? ' active' : ''}" id="slide-${esc(s.id)}" data-slide="${esc(s.id)}" data-accent="${esc(s.accent)}" data-accent2="${esc(s.accent2)}" aria-label="${esc(`${s.label} slide`)}" aria-roledescription="slide"${active ? '' : ' aria-hidden="true"'}${hidden}>
        <div class="bg-orbs" aria-hidden="true"><span class="orb orb-a"></span><span class="orb orb-b"></span></div>
        <div class="gridlines" aria-hidden="true"></div>
        <header class="brandbar">
          <div class="brand"><span class="mark" aria-hidden="true"></span><span>Copilot Wrapped</span></div>
          <div class="brand-right">${a.synthetic ? '<span class="pill synthetic">Synthetic demo</span>' : ''}<span class="pill subtle">${esc(yearLabel)}</span></div>
        </header>
        <div class="slide-body" style="display:flex;flex-direction:column;flex:1;min-height:0;position:relative;z-index:2">${s.body}</div>
        <footer class="slidefoot"><span>Local-only · nothing left your machine</span><span>${String(i + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}</span></footer>
      </section>`;
    })
    .join('\n');
  const progressHtml = slides
    .map((s, i) => `<button class="seg" type="button" data-goto="${i}" aria-label="Go to slide ${i + 1} of ${total}: ${esc(s.label)}" title="${esc(s.label)}"><span class="fill"></span></button>`)
    .join('');
  // Single-encode the aggregate: escapeScriptJson already runs JSON.stringify
  // and escapes <, >, & so the payload cannot break out of the <script> tag.
  // The client runtime does one JSON.parse, so it must receive an object, not
  // a JSON string wrapping the object.
  const dataJson = escapeScriptJson(a);
  const runtimeSource = storyRuntime.toString();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${STORY_CSP}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark">
<title>Copilot Wrapped — ${esc(yearLabel)}</title>
<style>${STORY_CSS}</style>
</head>
<body>
<div id="stage">
  <div id="viewport" aria-label="Copilot Wrapped story. Swipe or tap the sides to navigate.">
    <div id="deck">${slideHtml}</div>
  </div>
  <div id="chrome">
    <nav class="progress" id="progress" aria-label="Story progress">${progressHtml}</nav>
    <div class="controls">
      <div id="exportNote" aria-hidden="true"></div>
      <div class="utility">
        <button class="ctl chipbtn" id="saveBtn" type="button" title="Save the current slide as a 1080×1920 PNG">Save slide</button>
        <button class="ctl chipbtn accent" id="allBtn" type="button" title="Download every slide as a 1080×1920 PNG">Download all</button>
        <button class="ctl chipbtn" id="shareBtn" type="button" title="Share the current slide as an image (S)">Share</button>
      </div>
      <div class="transport" role="group" aria-label="Story controls">
        <button class="ctl icon" id="prevBtn" type="button" aria-label="Previous slide (Left arrow)" title="Previous slide (←)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button class="ctl primary" id="pauseBtn" type="button" data-state="playing" aria-label="Pause story (P)" title="Pause / play (P)"><svg class="ico ico-pause" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg><svg class="ico ico-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z"/></svg><svg class="ico ico-replay" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg></button>
        <button class="ctl icon" id="nextBtn" type="button" aria-label="Next slide (Right arrow)" title="Next slide (→)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
      </div>
    </div>
    <div id="status" class="sr-only" role="status" aria-live="polite"></div>
    <p class="sr-only">Use the left and right arrow keys or tap the sides of the story to navigate. Press P to pause or play, and S to share the current slide. Each slide exports as a 1080 by 1920 PNG.</p>
  </div>
</div>
<script id="wrapped-data" type="application/json">${dataJson}</script>
<script>(${runtimeSource})();</script>
</body>
</html>
`;
}

export { SLIDE_LABELS };
