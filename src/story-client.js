// Browser runtime embedded into generated HTML via Function.prototype.toString().
// Kept dependency-free and offline: no network APIs, no imports, no external assets.
export function storyRuntime() {
  'use strict';
  if (window.__wrappedBooted) return;
  window.__wrappedBooted = true;

  function boot() {
    var data = {};
    var dataEl = document.getElementById('wrapped-data');
    if (dataEl) {
      try {
        data = JSON.parse(dataEl.textContent || '{}') || {};
        // Tolerate a double-encoded payload (a JSON string wrapping the object).
        if (typeof data === 'string') data = JSON.parse(data) || {};
      } catch (e) {
        data = {};
      }
    }

    var stage = document.getElementById('stage');
    var viewport = document.getElementById('viewport');
    var deck = document.getElementById('deck');
    if (!stage || !viewport || !deck) return;
    var progressEl = document.getElementById('progress');
    var prevBtn = document.getElementById('prevBtn');
    var pauseBtn = document.getElementById('pauseBtn');
    var nextBtn = document.getElementById('nextBtn');
    var saveBtn = document.getElementById('saveBtn');
    var allBtn = document.getElementById('allBtn');
    var shareBtn = document.getElementById('shareBtn');
    var exportNote = document.getElementById('exportNote');
    var statusEl = document.getElementById('status');

    var slides = Array.prototype.slice.call(deck.querySelectorAll('.slide'));
    var segs = progressEl ? Array.prototype.slice.call(progressEl.querySelectorAll('[data-goto]')) : [];
    var total = slides.length;
    var SLIDE_MS = 7200;
    var W = 1080;
    var H = 1920;
    var FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

    var params = new URLSearchParams(window.location.search || '');
    var forcedStill = params.has('still');
    var motionQuery = null;
    try {
      motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    } catch (e) {
      motionQuery = null;
    }
    var still = forcedStill || !!(motionQuery && motionQuery.matches);

    var current = 0;
    var playing = false;
    var elapsed = 0;
    var rafId = 0;
    var lastTs = 0;
    var pointerStart = null;
    var moving = false;
    var moveTimer = 0;
    var exporting = false;
    var noteTimer = 0;

    function clamp(n, lo, hi) {
      return Math.max(lo, Math.min(hi, n));
    }
    function finite(v) {
      return typeof v === 'number' && Number.isFinite(v);
    }
    function int(v) {
      return finite(v) ? Math.round(v) : 0;
    }
    function list(v) {
      return Array.isArray(v) ? v : [];
    }
    function pad2(n) {
      return String(n).padStart(2, '0');
    }

    // ---------- formatting (must mirror src/story.js) ----------
    function fmtInt(value) {
      if (!finite(value)) return '—';
      var rounded = Math.round(value);
      var sign = rounded < 0 ? '-' : '';
      var digits = String(Math.abs(rounded));
      var out = '';
      for (var i = 0; i < digits.length; i += 1) {
        if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
        out += digits[i];
      }
      return sign + out;
    }
    function fmtTokens(value) {
      if (!finite(value)) return '—';
      if (Math.abs(value) >= 1e9) return (value / 1e9).toFixed(2) + 'B';
      if (Math.abs(value) >= 1e12) return (value / 1e12).toFixed(2) + 'T';
      return fmtInt(value);
    }
    function fmtDuration(ms) {
      if (!finite(ms) || ms <= 0) return '0m';
      var totalMinutes = Math.floor(ms / 60000);
      if (totalMinutes < 1) return '<1m';
      var days = Math.floor(totalMinutes / 1440);
      var hours = Math.floor((totalMinutes % 1440) / 60);
      var minutes = totalMinutes % 60;
      var parts = [];
      if (days > 0) parts.push(days + 'd');
      if (hours > 0) parts.push(hours + 'h');
      if (minutes > 0 && days === 0) parts.push(minutes + 'm');
      return parts.join(' ') || '0m';
    }
    function fmtHour(hour) {
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) return '';
      var suffix = hour < 12 ? 'AM' : 'PM';
      var h = hour % 12 === 0 ? 12 : hour % 12;
      return h + ' ' + suffix;
    }
    var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    function parseDateKey(key) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
      if (!m) return null;
      return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), key: key };
    }
    function fmtDateKey(key) {
      var p = parseDateKey(key);
      if (!p) return '—';
      return MONTHS_SHORT[p.m - 1] + ' ' + p.d + ', ' + p.y;
    }
    function fmtDateRange(startKey, endKey) {
      var a = parseDateKey(startKey);
      var b = parseDateKey(endKey);
      if (!a || !b) return '';
      if (a.key === b.key) return fmtDateKey(a.key);
      if (a.y === b.y) return MONTHS_SHORT[a.m - 1] + ' ' + a.d + ' – ' + MONTHS_SHORT[b.m - 1] + ' ' + b.d + ', ' + a.y;
      return fmtDateKey(a.key) + ' – ' + fmtDateKey(b.key);
    }
    function fmtCost(cost) {
      if (!cost || !finite(cost.totalCost)) return '—';
      var currency = String(cost.currency || 'USD');
      var symbols = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹' };
      var symbol = symbols[currency];
      var amount = Math.abs(cost.totalCost);
      var digits = amount > 0 && amount < 0.01 ? 4 : 2;
      var text = cost.totalCost.toFixed(digits);
      return symbol ? symbol + text : text + ' ' + currency;
    }
    function sourceLabel(source) {
      return source === 'copilot-cli' ? 'Copilot CLI' : source === 'vscode' ? 'VS Code' : 'Unknown source';
    }
    function fmtMonthKey(key) {
      var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
      return m ? MONTHS_SHORT[Number(m[2]) - 1] + ' ' + m[1] : '—';
    }
    function fmtQuarterKey(key) {
      var m = /^(\d{4})-Q([1-4])$/.exec(String(key || ''));
      return m ? 'Q' + m[2] + ' ' + m[1] : '—';
    }
    function fmtRatio(value) {
      return finite(value) ? value.toFixed(1) : '—';
    }
    function fmtMultiple(value) {
      if (!finite(value)) return '—';
      return Number.isInteger(value) ? fmtInt(value) : value.toFixed(1);
    }
    var FOCUS_STYLES = {
      deep: { title: 'Deep focuser', blurb: 'Most active days stayed with a single project.' },
      juggler: { title: 'Context juggler', blurb: 'A typical active day spread across several projects.' },
      balanced: { title: 'Balanced switcher', blurb: 'A mix of single-project days and multi-project days.' },
    };
    function outcomeText(tool) {
      var parts = [];
      if (finite(tool.success)) parts.push(fmtInt(tool.success) + ' success');
      if (finite(tool.failure)) parts.push(fmtInt(tool.failure) + ' failure' + (int(tool.failure) === 1 ? '' : 's'));
      return parts.length > 0 ? parts.join(' · ') + ' recorded' : 'Outcomes not recorded';
    }
    function barFrac(count, max) {
      if (!finite(count) || !finite(max) || max <= 0 || count <= 0) return 0;
      return Math.max(2, Math.min(100, (count / max) * 100)) / 100;
    }

    // ---------- canvas primitives ----------
    function hexToRgb(hex) {
      var s = String(hex || '').trim();
      if (s.charAt(0) === '#') s = s.slice(1);
      if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      var n = parseInt(s, 16);
      if (!Number.isFinite(n) || s.length !== 6) return [255, 255, 255];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function rgba(hex, alpha) {
      var c = hexToRgb(hex);
      return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + alpha + ')';
    }
    function mixHex(a, b, t) {
      var ca = hexToRgb(a);
      var cb = hexToRgb(b);
      var out = '#';
      for (var i = 0; i < 3; i += 1) {
        var v = Math.round(ca[i] + (cb[i] - ca[i]) * t);
        out += ('0' + v.toString(16)).slice(-2);
      }
      return out;
    }
    function setFont(ctx, weight, size, family) {
      ctx.font = String(weight) + ' ' + String(size) + 'px ' + (family || FONT);
    }
    function setTracking(ctx, value) {
      try {
        if ('letterSpacing' in ctx) ctx.letterSpacing = value;
      } catch (e) {}
    }
    function makeGrad(ctx, x0, y0, x1, y1, stops) {
      var g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (var i = 0; i < stops.length; i += 1) g.addColorStop(stops[i][0], stops[i][1]);
      return g;
    }
    function roundRectPath(ctx, x, y, w, h, r) {
      var tl, tr, br, bl;
      if (Array.isArray(r)) {
        tl = r[0]; tr = r[1]; br = r[2]; bl = r[3];
      } else {
        tl = tr = br = bl = r || 0;
      }
      var m = Math.min(w / 2, h / 2);
      tl = Math.min(tl, m); tr = Math.min(tr, m); br = Math.min(br, m); bl = Math.min(bl, m);
      ctx.beginPath();
      ctx.moveTo(x + tl, y);
      ctx.lineTo(x + w - tr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
      ctx.lineTo(x + w, y + h - br);
      ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
      ctx.lineTo(x + bl, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
      ctx.lineTo(x, y + tl);
      ctx.quadraticCurveTo(x, y, x + tl, y);
      ctx.closePath();
    }
    function fillRound(ctx, x, y, w, h, r, fill) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }
    function strokeRound(ctx, x, y, w, h, r, stroke, lineWidth) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1;
      ctx.stroke();
      ctx.restore();
    }
    function drawCard(ctx, x, y, w, h, opts) {
      opts = opts || {};
      var radius = opts.radius === undefined ? 36 : opts.radius;
      fillRound(ctx, x, y, w, h, radius, opts.fill || 'rgba(255,255,255,.065)');
      strokeRound(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius, opts.stroke || 'rgba(255,255,255,.12)', opts.lineWidth || 1);
    }
    function fitFont(ctx, text, maxWidth, start, min, weight, family) {
      var size = start;
      var t = String(text == null ? '' : text);
      while (size > min) {
        setFont(ctx, weight, size, family);
        if (ctx.measureText(t).width <= maxWidth) break;
        size -= 2;
      }
      if (size < min) size = min;
      setFont(ctx, weight, size, family);
      return size;
    }
    function wrapLines(ctx, text, maxWidth) {
      var raw = String(text == null ? '' : text).split(/\r?\n/);
      var out = [];
      function breakLong(word) {
        var chunk = '';
        for (var c = 0; c < word.length; c += 1) {
          var ch = word.charAt(c);
          if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        return chunk;
      }
      for (var p = 0; p < raw.length; p += 1) {
        var para = raw[p].trim();
        if (!para) {
          out.push('');
          continue;
        }
        var words = para.split(/\s+/);
        var line = '';
        for (var i = 0; i < words.length; i += 1) {
          var word = words[i];
          if (!line) {
            if (ctx.measureText(word).width > maxWidth) line = breakLong(word);
            else line = word;
          } else {
            var test = line + ' ' + word;
            if (ctx.measureText(test).width <= maxWidth) {
              line = test;
            } else {
              out.push(line);
              if (ctx.measureText(word).width > maxWidth) line = breakLong(word);
              else line = word;
            }
          }
        }
        if (line) out.push(line);
      }
      return out;
    }
    function drawWrapped(ctx, text, x, y, maxWidth, lineHeight, align) {
      var lines = wrapLines(ctx, text, maxWidth);
      ctx.textAlign = align || 'left';
      for (var i = 0; i < lines.length; i += 1) ctx.fillText(lines[i], x, y + i * lineHeight);
      ctx.textAlign = 'left';
      return y + Math.max(1, lines.length) * lineHeight;
    }
    function drawFittedText(ctx, text, x, baseline, maxWidth, weight, size, color, family) {
      setFont(ctx, weight, size, family || FONT);
      var t = String(text == null ? '' : text);
      ctx.textAlign = 'left';
      ctx.fillStyle = color;
      if (ctx.measureText(t).width <= maxWidth) {
        ctx.fillText(t, x, baseline);
        return;
      }
      while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
      ctx.fillText(t.replace(/\s+$/, '') + '…', x, baseline);
    }
    function drawPill(ctx, text, x, y, h, opts) {
      opts = opts || {};
      var size = opts.size || 23;
      var weight = opts.weight || 700;
      var padX = opts.padX === undefined ? 22 : opts.padX;
      var family = opts.family || FONT;
      setFont(ctx, weight, size, family);
      var tw = ctx.measureText(String(text)).width;
      var w = tw + padX * 2;
      var drawX = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
      var radius = opts.radius === undefined ? h / 2 : opts.radius;
      roundRectPath(ctx, drawX, y, w, h, radius);
      if (opts.grad) ctx.fillStyle = makeGrad(ctx, drawX, y, drawX + w, y + h, opts.grad);
      else ctx.fillStyle = opts.bg || 'rgba(255,255,255,.09)';
      ctx.fill();
      if (opts.border) {
        ctx.strokeStyle = opts.border;
        ctx.lineWidth = opts.borderWidth || 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = opts.color || '#f7f8fc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(text), drawX + padX, y + h / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      return { width: w, x: drawX };
    }
    function drawRuns(ctx, runs, x, baseline, opts) {
      opts = opts || {};
      var size = opts.size || 36;
      var family = opts.family || FONT;
      var maxWidth = opts.maxWidth || 1e9;
      var min = opts.min || 18;
      function measure(sz) {
        var total = 0;
        for (var i = 0; i < runs.length; i += 1) {
          var r = runs[i];
          setFont(ctx, r.weight || opts.weight || 700, sz, family);
          total += ctx.measureText(String(r.text)).width;
        }
        return total;
      }
      while (size > min && measure(size) > maxWidth) size -= 1;
      var cx = x;
      ctx.textAlign = 'left';
      for (var j = 0; j < runs.length; j += 1) {
        var run = runs[j];
        setFont(ctx, run.weight || opts.weight || 700, size, family);
        ctx.fillStyle = run.color || opts.color || '#f7f8fc';
        ctx.fillText(String(run.text), cx, baseline);
        cx += ctx.measureText(String(run.text)).width;
      }
      return cx - x;
    }
    function drawWrappedRuns(ctx, runs, x, y, maxWidth, lineHeight, size, weight) {
      // Rarely needed: wrap a sequence of colored runs into lines by words.
      setFont(ctx, weight || 700, size, FONT);
      var spaceW = ctx.measureText(' ').width;
      var tokens = [];
      for (var i = 0; i < runs.length; i += 1) {
        var r = runs[i];
        setFont(ctx, r.weight || weight || 700, size, FONT);
        var parts = String(r.text).split(' ');
        for (var p = 0; p < parts.length; p += 1) {
          if (parts[p] !== '') tokens.push({ text: parts[p], color: r.color || '#f7f8fc', weight: r.weight || weight || 700 });
        }
      }
      var lines = [[]];
      var lineW = 0;
      for (var t = 0; t < tokens.length; t += 1) {
        setFont(ctx, tokens[t].weight, size, FONT);
        var w = ctx.measureText(tokens[t].text).width;
        if (lineW > 0 && lineW + spaceW + w > maxWidth) {
          lines.push([]);
          lineW = 0;
        }
        lines[lines.length - 1].push(tokens[t]);
        lineW += (lineW > 0 ? spaceW : 0) + w;
      }
      ctx.textAlign = 'left';
      for (var l = 0; l < lines.length; l += 1) {
        var cx = x;
        for (var k = 0; k < lines[l].length; k += 1) {
          var tok = lines[l][k];
          setFont(ctx, tok.weight, size, FONT);
          ctx.fillStyle = tok.color;
          ctx.fillText(tok.text, cx, y + l * lineHeight);
          cx += ctx.measureText(tok.text).width + spaceW;
        }
      }
      return y + lines.length * lineHeight;
    }
    function drawCallout(ctx, text, x, y, w) {
      setFont(ctx, 600, 27, FONT);
      var innerW = w - 60 - 34 - 18;
      var lines = wrapLines(ctx, text, innerW);
      var height = 52 + Math.max(1, lines.length) * 37;
      fillRound(ctx, x, y, w, height, 26, 'rgba(255,184,77,.10)');
      strokeRound(ctx, x + 0.5, y + 0.5, w - 1, height - 1, 26, 'rgba(255,184,77,.32)', 1);
      ctx.fillStyle = '#ffb84d';
      ctx.beginPath();
      ctx.arc(x + 30 + 17, y + 26 + 17, 17, 0, Math.PI * 2);
      ctx.fill();
      setFont(ctx, 900, 22, FONT);
      ctx.fillStyle = '#1b1200';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('i', x + 30 + 17, y + 26 + 18);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      setFont(ctx, 600, 27, FONT);
      ctx.fillStyle = '#ffe0ae';
      var tx = x + 30 + 34 + 18;
      for (var i = 0; i < lines.length; i += 1) ctx.fillText(lines[i], tx, y + 26 + 28 + i * 37);
      return y + height;
    }
    function drawNote(ctx, text, y, maxWidth) {
      setFont(ctx, 500, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      return drawWrapped(ctx, text, 64, y, maxWidth || 952, 34, 'left');
    }
    function drawFineprint(ctx, text, y) {
      setFont(ctx, 500, 26, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      return drawWrapped(ctx, text, 64, y, 952, 36, 'left');
    }
    function drawEyebrow(ctx, text, accent) {
      fillRound(ctx, 64, 190, 36, 4, 2, accent);
      setFont(ctx, 800, 26, FONT);
      setTracking(ctx, '5px');
      ctx.fillStyle = accent;
      ctx.textAlign = 'left';
      ctx.fillText(String(text || '').toUpperCase(), 116, 211);
      setTracking(ctx, '0px');
    }
    function parseHeadline(text) {
      var parts = String(text || '').split('*');
      var words = [];
      for (var i = 0; i < parts.length; i += 1) {
        var accent = i % 2 === 1;
        var pieces = parts[i].split(/\s+/);
        for (var j = 0; j < pieces.length; j += 1) {
          if (pieces[j]) words.push({ text: pieces[j], accent: accent });
        }
      }
      return words;
    }
    function layoutHeadline(ctx, words, maxWidth) {
      for (var size = 88; size >= 56; size -= 2) {
        setFont(ctx, 900, size, FONT);
        setTracking(ctx, '-0.038em');
        var space = ctx.measureText(' ').width;
        var lines = [[]];
        var lineW = 0;
        var fits = true;
        for (var i = 0; i < words.length; i += 1) {
          var ww = ctx.measureText(words[i].text).width;
          var cur = lines[lines.length - 1];
          var add = cur.length ? space + ww : ww;
          if (lineW + add > maxWidth && cur.length) {
            lines.push([words[i]]);
            lineW = ww;
          } else {
            cur.push(words[i]);
            lineW += add;
          }
          if (lines.length > 2) {
            fits = false;
            break;
          }
        }
        if (fits) return { size: size, lines: lines };
      }
      setFont(ctx, 900, 56, FONT);
      setTracking(ctx, '-0.038em');
      var s2 = ctx.measureText(' ').width;
      var ls = [[]];
      var lw = 0;
      for (var k = 0; k < words.length; k += 1) {
        var w2 = ctx.measureText(words[k].text).width;
        var c2 = ls[ls.length - 1];
        if (lw + (c2.length ? s2 + w2 : w2) > maxWidth && c2.length) {
          ls.push([words[k]]);
          lw = w2;
        } else {
          c2.push(words[k]);
          lw += (c2.length > 1 ? s2 : 0) + w2;
        }
      }
      return { size: 56, lines: ls };
    }
    function drawHeadlineLayout(ctx, layout, accent, accent2, startY) {
      var size = layout.size;
      var lines = layout.lines;
      var lineH = size * 1.03;
      var baseline = (startY || 310) + size * 0.80;
      var grad = makeGrad(ctx, 64, baseline - size, 1016, baseline + size, [[0, accent], [1, accent2]]);
      setFont(ctx, 900, size, FONT);
      setTracking(ctx, '-0.038em');
      ctx.textAlign = 'left';
      var space = ctx.measureText(' ').width;
      for (var l = 0; l < lines.length; l += 1) {
        var x = 64;
        for (var i = 0; i < lines[l].length; i += 1) {
          var word = lines[l][i];
          ctx.fillStyle = word.accent ? grad : '#f7f8fc';
          ctx.fillText(word.text, x, baseline + l * lineH);
          x += ctx.measureText(word.text).width + space;
        }
      }
      setTracking(ctx, '0px');
      return { y: baseline + (lines.length - 1) * lineH + 42, size: size, lines: lines.length };
    }
    function drawHeader(ctx, eyebrowText, headlineText, accent, accent2) {
      drawEyebrow(ctx, eyebrowText, accent);
      var layout = layoutHeadline(ctx, parseHeadline(headlineText), 952);
      return drawHeadlineLayout(ctx, layout, accent, accent2, 310).y;
    }

    // ---------- background / chrome ----------
    function drawBackground(ctx, accent, accent2) {
      ctx.fillStyle = '#04050a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = makeGrad(ctx, 0, 0, W, H, [[0, '#0c0f22'], [0.52, '#070915'], [1, '#04050a']]);
      ctx.fillRect(0, 0, W, H);
      var g1 = ctx.createRadialGradient(0.78 * W, 0.08 * H, 0, 0.78 * W, 0.08 * H, 700);
      g1.addColorStop(0, rgba(accent, 0.16));
      g1.addColorStop(0.45, rgba(accent, 0.04));
      g1.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);
      var g2 = ctx.createRadialGradient(0.12 * W, 0.9 * H, 0, 0.12 * W, 0.9 * H, 760);
      g2.addColorStop(0, rgba(accent2, 0.14));
      g2.addColorStop(0.5, rgba(accent2, 0.035));
      g2.addColorStop(1, rgba(accent2, 0));
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,.022)';
      ctx.lineWidth = 1;
      for (var x = 0.5; x <= W; x += 90) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (var y = 0.5; y <= H; y += 90) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }
    function drawBrandMark(ctx, x, y, size, accent, accent2) {
      fillRound(ctx, x, y, size, size, Math.max(4, Math.round(size * 0.3)), makeGrad(ctx, x, y, x + size, y + size, [[0, accent], [1, accent2]]));
      ctx.save();
      ctx.translate(x + size / 2, y + size / 2);
      ctx.rotate(Math.PI / 4);
      var inner = Math.round(size * 0.4);
      fillRound(ctx, -inner / 2, -inner / 2, inner, inner, Math.max(2, Math.round(inner * 0.22)), '#070915');
      ctx.restore();
    }
    function drawChrome(ctx, S, index, totalSlides) {
      var accent = S.accent;
      var accent2 = S.accent2;
      drawBrandMark(ctx, 64, 132, 30, accent, accent2);
      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '3.1px');
      ctx.fillStyle = 'rgba(247,248,252,.82)';
      ctx.textAlign = 'left';
      ctx.fillText('COPILOT WRAPPED', 108, 155);
      setTracking(ctx, '0px');

      var yearW = drawPill(ctx, S.yearLabel, 1016, 124, 46, {
        align: 'right',
        size: 23,
        weight: 600,
        padX: 22,
        bg: 'rgba(255,255,255,.09)',
        border: 'rgba(255,255,255,.15)',
        color: 'rgba(247,248,252,.78)',
      });
      if (S.synthetic) {
        drawPill(ctx, 'Synthetic demo', 1016 - yearW.width - 10, 124, 46, {
          align: 'right',
          size: 23,
          weight: 800,
          padX: 22,
          bg: 'rgba(255,184,77,.16)',
          border: 'rgba(255,184,77,.55)',
          color: '#ffd391',
        });
      }

      setFont(ctx, 600, 22, FONT);
      setTracking(ctx, '0.9px');
      ctx.fillStyle = 'rgba(247,248,252,.42)';
      ctx.textAlign = 'left';
      ctx.fillText('LOCAL-ONLY · NOTHING LEFT YOUR MACHINE', 64, 1662);
      ctx.textAlign = 'right';
      ctx.fillText(pad2(index + 1) + ' / ' + pad2(totalSlides), 1016, 1662);
      ctx.textAlign = 'left';
      setTracking(ctx, '0px');
    }

    // ---------- shared slide data math ----------
    function buildHeatmap(activity, aggregate) {
      var daily = list(activity.daily).filter(function (d) {
        return d && parseDateKey(d.date);
      });
      var turnsByKey = {};
      var maxTurns = 0;
      for (var i = 0; i < daily.length; i += 1) {
        var t = int(daily[i].turns);
        turnsByKey[daily[i].date] = t;
        if (t > maxTurns) maxTurns = t;
      }
      if (daily.length === 0) return { cells: [], maxTurns: 0, label: 'No dated activity yet' };
      var sortedKeys = Object.keys(turnsByKey).sort();
      var rangeStart;
      var rangeEnd;
      if (aggregate.all) {
        var endDate = parseDateKey(sortedKeys[sortedKeys.length - 1]);
        var endMs = Date.UTC(endDate.y, endDate.m - 1, endDate.d);
        rangeEnd = endMs;
        var earliest = -Infinity;
        for (var k = 0; k < daily.length; k += 1) {
          var p = parseDateKey(daily[k].date);
          var ms = Date.UTC(p.y, p.m - 1, p.d);
          if (ms < earliest || earliest === -Infinity) earliest = ms;
        }
        rangeStart = Math.min(earliest, endMs - 370 * 86400000);
      } else {
        var year = finite(aggregate.year) ? Math.round(aggregate.year) : new Date().getFullYear();
        rangeStart = Date.UTC(year, 0, 1);
        rangeEnd = Date.UTC(year, 11, 31);
      }
      function dow(ms) {
        return (new Date(ms).getUTCDay() + 6) % 7;
      }
      var gridStart = rangeStart - dow(rangeStart) * 86400000;
      var gridEnd = rangeEnd + (6 - dow(rangeEnd)) * 86400000;
      var cells = [];
      for (var ms2 = gridStart; ms2 <= gridEnd; ms2 += 86400000) {
        var d = new Date(ms2);
        var key = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
        if (ms2 < rangeStart || ms2 > rangeEnd) {
          cells.push({ empty: true, key: key, turns: 0, level: 0 });
        } else {
          var turns = turnsByKey[key] || 0;
          var ratio = maxTurns > 0 ? turns / maxTurns : 0;
          var level = turns === 0 ? 0 : ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
          cells.push({ empty: false, key: key, turns: turns, level: level });
        }
      }
      return { cells: cells, maxTurns: maxTurns, label: 'Activity heatmap for ' + sortedKeys[0] + ' to ' + sortedKeys[sortedKeys.length - 1] };
    }
    function buildMonthSeries(activity, aggregate) {
      var monthly = list(activity.monthly);
      var map = {};
      for (var i = 0; i < monthly.length; i += 1) {
        if (monthly[i] && monthly[i].month) map[monthly[i].month] = int(monthly[i].turns);
      }
      if (!aggregate.all) {
        var year = finite(aggregate.year) ? Math.round(aggregate.year) : new Date().getFullYear();
        var out = [];
        for (var m = 1; m <= 12; m += 1) {
          var key = year + '-' + pad2(m);
          out.push({ key: key, label: MONTHS_SHORT[m - 1], turns: map[key] || 0 });
        }
        return out;
      }
      var keys = Object.keys(map).sort().slice(-12);
      return keys.map(function (k) {
        return { key: k, label: k.slice(2), turns: map[k] || 0 };
      });
    }

    // ---------- slide renderers ----------
    function drawFloatingGlyphs(ctx, accent, accent2) {
      ctx.save();
      setFont(ctx, 900, 74, MONO);
      ctx.fillStyle = rgba(accent, 0.55);
      ctx.textAlign = 'right';
      ctx.fillText('{ }', 1016 - 86 + 60, 310);
      setFont(ctx, 900, 54, MONO);
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.fillText('</>', 1016 - 200 + 70, 420);
      setFont(ctx, 900, 62, MONO);
      ctx.fillStyle = rgba(accent2, 0.8);
      ctx.fillText('✦', 1016 - 120 + 35, 1480);
      setFont(ctx, 900, 46, MONO);
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.textAlign = 'left';
      ctx.fillText('→', 70, 850);
      ctx.restore();
    }

    function drawIntro(ctx, S) {
      var a = S.aggregate;
      var act = S.activity;
      var totals = S.totals;
      var accent = S.accent;
      var accent2 = S.accent2;
      drawFloatingGlyphs(ctx, accent, accent2);
      var y = S.synthetic ? 248 : 330;
      drawPill(ctx, 'Local-only year in review', 64, y, 48, {
        grad: [[0, accent], [1, accent2]],
        color: '#070915',
        size: 24,
        weight: 800,
        padX: 24,
      });
      y += 48 + 34;

      setFont(ctx, 900, 172, FONT);
      setTracking(ctx, '-0.045em');
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,.78)';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(0,0,0,0)';
      var base1 = y + 150;
      ctx.strokeText('Copilot', 64, base1);
      setTracking(ctx, '-0.055em');
      ctx.fillStyle = makeGrad(ctx, 64, base1 - 150, 820, base1 + 20, [[0, '#ffffff'], [0.04, '#ffffff'], [0.55, accent], [1, accent2]]);
      ctx.fillText('Wrapped', 64, base1 + 155);
      setTracking(ctx, '0px');
      y = base1 + 155 + 40;

      var yb = y + 150;
      var yearLabel = S.yearLabel;
      var ySize = fitFont(ctx, yearLabel, 690, 170, 90, 900, FONT);
      setTracking(ctx, '-0.06em');
      setFont(ctx, 900, ySize, FONT);
      setTracking(ctx, '-0.06em');
      ctx.fillStyle = makeGrad(ctx, 64, yb - ySize, 64 + 700, yb, [[0, accent], [1, accent2]]);
      ctx.fillText(yearLabel, 64, yb);
      var yearW = ctx.measureText(yearLabel).width;
      setTracking(ctx, '0px');
      var subLines = a.all ? ['All-time', 'edition'] : ['Year in', 'review'];
      setFont(ctx, 700, 34, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.62)';
      var subX = Math.min(64 + yearW + 24, 930);
      ctx.fillText(subLines[0], subX, yb - 52);
      ctx.fillText(subLines[1], subX, yb - 12);
      y = yb + 46;

      setFont(ctx, 800, 46, FONT);
      var nameX = 64;
      var nameBase = y + 42;
      if (a.name) {
        var nameText = String(a.name);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(nameText, nameX, nameBase);
        nameX += ctx.measureText(nameText).width;
        ctx.fillStyle = accent;
        ctx.fillText("'s year", nameX, nameBase);
      } else {
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText('Your year with ', nameX, nameBase);
        nameX += ctx.measureText('Your year with ').width;
        ctx.fillStyle = accent;
        ctx.fillText('Copilot', nameX, nameBase);
      }
      y = nameBase + 34;

      var sessions = int(totals.sessions);
      var turns = int(totals.turns);
      var lead =
        sessions === 0
          ? 'No Copilot sessions found for ' + yearLabel + ' yet. Try --all, another --year, --demo, or --diagnose to check local data discovery.'
          : fmtInt(sessions) + ' sessions and ' + fmtInt(turns) + ' turns, read locally from your machine. Nothing was uploaded.';
      setFont(ctx, 500, 38, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.74)';
      var leadNext = drawWrapped(ctx, lead, 64, y + 32, 880, 52, 'left');
      y = leadNext + 6;

      if (S.synthetic) {
        var synthText = a.syntheticLabel || 'Synthetic demo data — not real activity';
        setFont(ctx, 900, 20, FONT);
        setTracking(ctx, '2.4px');
        var badgeW = ctx.measureText('DEMO').width + 24;
        setTracking(ctx, '0px');
        setFont(ctx, 800, 28, FONT);
        var textW = ctx.measureText(synthText).width;
        var totalW = 26 * 2 + badgeW + 14 + textW;
        var bh = 64;
        if (totalW > 952) {
          var smaller = fitFont(ctx, synthText, 952 - 52 - badgeW - 14, 28, 16, 800, FONT);
          textW = ctx.measureText(synthText).width;
          totalW = 52 + badgeW + 14 + textW;
        }
        var bx = 64;
        fillRound(ctx, bx, y, totalW, bh, 22, 'rgba(255,184,77,.14)');
        strokeRound(ctx, bx + 0.5, y + 0.5, totalW - 1, bh - 1, 22, 'rgba(255,184,77,.5)', 1);
        var innerBadgeH = 36;
        fillRound(ctx, bx + 26, y + (bh - innerBadgeH) / 2, badgeW, innerBadgeH, 10, '#ffb84d');
        setFont(ctx, 900, 20, FONT);
        setTracking(ctx, '2.4px');
        ctx.fillStyle = '#1b1200';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('DEMO', bx + 26 + badgeW / 2 + 1, y + bh / 2 + 1);
        setTracking(ctx, '0px');
        ctx.textAlign = 'left';
        setFont(ctx, 800, smaller || 28, FONT);
        ctx.fillStyle = '#ffe0ae';
        ctx.fillText(synthText, bx + 26 + badgeW + 14, y + bh / 2 + 1);
        ctx.textBaseline = 'alphabetic';
        y += bh + 22;
      }

      var pillSpecs = ['Read locally', 'No cloud', 'No tracking'];
      var px = 64;
      for (var i = 0; i < pillSpecs.length; i += 1) {
        var pr = drawPill(ctx, pillSpecs[i], px, y, 48, {
          size: 24,
          weight: 700,
          padX: 22,
          bg: 'rgba(255,255,255,.09)',
          border: 'rgba(255,255,255,.15)',
          color: 'rgba(247,248,252,.9)',
        });
        px += pr.width + 12;
      }
      y += 48 + 22;

      strokeRound(ctx, 64, y, 54, 54, 27, 'rgba(255,255,255,.3)', 1.5);
      setFont(ctx, 800, 28, FONT);
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.fillText('→', 64 + 27, y + 36);
      ctx.textAlign = 'left';
      setFont(ctx, 600, 28, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      ctx.fillText('Tap the sides or press → to begin', 64 + 54 + 16, y + 36);
    }

    function drawVolume(ctx, S) {
      var totals = S.totals;
      var activity = S.activity;
      var coverage = S.coverage || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      drawEyebrow(ctx, '01 · Year in volume', accent);
      var sessions = int(totals.sessions);
      var turns = int(totals.turns);
      var userTurns = int(totals.userTurns);
      var assistantTurns = int(totals.assistantTurns);
      var activeDays = int(activity.activeDays);
      var top;
      if (sessions === 0) {
        setFont(ctx, 500, 38, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.74)';
        var next = drawWrapped(
          ctx,
          'No sessions were found for this selection. Try --all, another --year, or run --diagnose to see which roots were discovered.',
          64,
          342,
          880,
          52,
          'left'
        );
        top = next + 6;
      } else {
        var layout = layoutHeadline(ctx, parseHeadline('A year of *building out loud.*'), 952);
        top = drawHeadlineLayout(ctx, layout, accent, accent2, 310).y + 10;
      }

      var sources = totals.sources || {};
      var cli = sources.copilotCli || {};
      var vs = sources.vscode || {};
      var cliSessions = int(cli.sessions);
      var vsSessions = int(vs.sessions);
      var cliShare = sessions > 0 ? Math.round((cliSessions / sessions) * 100) : 0;
      var vsShare = sessions > 0 ? 100 - cliShare : 0;

      // Hero volume cards
      var heroH = 342;
      var x1 = 64, w1 = 488, x2 = 572, w2 = 444;
      drawCard(ctx, x1, top, w1, heroH);
      drawCard(ctx, x2, top, w2, heroH);
      setFont(ctx, 800, 32, FONT);
      setTracking(ctx, '0.08em');
      ctx.fillStyle = 'rgba(247,248,252,.8)';
      ctx.fillText('SESSIONS', x1 + 40, top + 66);
      ctx.fillText('TURNS', x2 + 40, top + 66);
      setTracking(ctx, '0px');

      var sSize = fitFont(ctx, fmtInt(sessions), w1 - 80, 200, 100, 900, FONT);
      setTracking(ctx, '-0.06em');
      setFont(ctx, 900, sSize, FONT);
      setTracking(ctx, '-0.06em');
      ctx.fillStyle = makeGrad(ctx, x1 + 40, top + 80, x1 + 40 + 420, top + 260, [[0.04, '#ffffff'], [0.64, accent], [1, accent2]]);
      ctx.fillText(fmtInt(sessions), x1 + 40, top + 244);
      var tSize = fitFont(ctx, fmtInt(turns), w2 - 80, 180, 96, 900, FONT);
      setFont(ctx, 900, tSize, FONT);
      setTracking(ctx, '-0.06em');
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText(fmtInt(turns), x2 + 40, top + 244);
      setTracking(ctx, '0px');
      setFont(ctx, 600, 27, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      ctx.fillText(fmtInt(activeDays) + ' active days', x1 + 40, top + 306);
      ctx.fillText(fmtInt(userTurns) + ' you · ' + fmtInt(assistantTurns) + ' Copilot', x2 + 40, top + 306);

      // Source cards
      var srcTop = top + heroH + 26;
      var srcH = 266;
      var srcCards = [
        { x: 64, w: 466, label: 'GitHub Copilot CLI', src: '#5cf2d6', src2: '#4f7dff', sessions: cliSessions, turns: int(cli.turns), users: int(cli.userTurns), share: sessions > 0 ? cliShare : 0 },
        { x: 550, w: 466, label: 'VS Code Copilot Chat', src: '#9d8cff', src2: '#5ad8ff', sessions: vsSessions, turns: int(vs.turns), users: int(vs.userTurns), share: sessions > 0 ? vsShare : 0 },
      ];
      for (var i = 0; i < srcCards.length; i += 1) {
        var sc = srcCards[i];
        drawCard(ctx, sc.x, srcTop, sc.w, srcH);
        ctx.save();
        ctx.shadowColor = sc.src;
        ctx.shadowBlur = 18;
        ctx.fillStyle = sc.src;
        ctx.beginPath();
        ctx.arc(sc.x + 43, srcTop + 48, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        setFont(ctx, 800, 28, FONT);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(sc.label, sc.x + 66, srcTop + 57);
        var big = String(fmtInt(sc.sessions));
        var bs = fitFont(ctx, big, 250, 82, 48, 900, FONT);
        setTracking(ctx, '-0.04em');
        setFont(ctx, 900, bs, FONT);
        setTracking(ctx, '-0.04em');
        ctx.fillStyle = sc.src;
        ctx.fillText(big, sc.x + 34, srcTop + 148);
        var bw = ctx.measureText(big).width;
        setTracking(ctx, '0px');
        setFont(ctx, 700, 28, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.62)';
        ctx.fillText('sessions', sc.x + 34 + bw + 12, srcTop + 148);
        var barX = sc.x + 34, barW = sc.w - 68, barY = srcTop + 176;
        fillRound(ctx, barX, barY, barW, 18, 9, 'rgba(255,255,255,.11)');
        if (sc.share > 0) {
          var fillW = Math.max(4, Math.round((barW * sc.share) / 100));
          fillRound(ctx, barX, barY, fillW, 18, 9, makeGrad(ctx, barX, barY, barX + barW, barY, [[0, sc.src], [1, sc.src2]]));
        }
        setFont(ctx, 600, 26, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.6)';
        ctx.fillText(fmtInt(sc.turns) + ' turns · ' + fmtInt(sc.users) + ' yours', sc.x + 34, srcTop + 232);
      }

      // Split card
      var splitTop = srcTop + srcH + 26;
      var splitH = 122;
      drawCard(ctx, 64, splitTop, 952, splitH);
      var sbX = 64 + 34, sbW = 952 - 68, sbY = splitTop + 30;
      fillRound(ctx, sbX, sbY, sbW, 22, 11, 'rgba(255,255,255,.09)');
      ctx.save();
      roundRectPath(ctx, sbX, sbY, sbW, 22, 11);
      ctx.clip();
      var cliW = Math.round((sbW * cliShare) / 100);
      var vsW = sbW - cliW;
      if (cliW > 0) {
        ctx.fillStyle = makeGrad(ctx, sbX, 0, sbX + cliW, 0, [[0, '#5cf2d6'], [1, '#4f7dff']]);
        ctx.fillRect(sbX, sbY, cliW, 22);
      }
      if (vsW > 0) {
        ctx.fillStyle = makeGrad(ctx, sbX + cliW, 0, sbX + sbW, 0, [[0, '#9d8cff'], [1, '#5ad8ff']]);
        ctx.fillRect(sbX + cliW, sbY, vsW, 22);
      }
      ctx.restore();
      var legendBase = splitTop + 94;
      setFont(ctx, 600, 25, FONT);
      var leftBold = cliShare + '%';
      ctx.fillStyle = '#f7f8fc';
      setFont(ctx, 800, 25, FONT);
      ctx.fillText(leftBold, sbX, legendBase);
      var lbw = ctx.measureText(leftBold).width;
      setFont(ctx, 600, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.68)';
      ctx.fillText(' Copilot CLI', sbX + lbw, legendBase);
      setFont(ctx, 800, 25, FONT);
      var rightBold = vsShare + '%';
      var rightRest = ' VS Code';
      var rbw = ctx.measureText(rightBold).width;
      setFont(ctx, 600, 25, FONT);
      var rrw = ctx.measureText(rightRest).width;
      var rightStart = 64 + 952 - 34 - rbw - rrw;
      setFont(ctx, 800, 25, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText(rightBold, rightStart, legendBase);
      setFont(ctx, 600, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.68)';
      ctx.fillText(rightRest, rightStart + rbw, legendBase);

      var y = splitTop + splitH;
      var filters = coverage.filters || {};
      if (int(filters.yearExcluded) > 0) {
        y += 18;
        y = drawCallout(
          ctx,
          fmtInt(filters.yearExcluded) + ' sessions fall outside ' + S.yearLabel + ' and are excluded. Use --all or choose a different year to include them.',
          64,
          y,
          952
        );
      }
      if (int(filters.undatedExcluded) > 0) {
        y += 18;
        y = drawCallout(
          ctx,
          fmtInt(filters.undatedExcluded) + ' undated sessions could not be placed in a year, so they are left out rather than guessed.',
          64,
          y,
          952
        );
      }
      drawNote(ctx, 'Source split is by sessions. CLI and VS Code sessions are never merged just because they look alike.', y + 26 + 20, 952);
    }

    function drawActivity(ctx, S) {
      var activity = S.activity;
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(ctx, '02 · Activity', 'Your always-on *cadence.*', accent, accent2);
      var top = headerY + 10;
      var cardH = 332;
      var c1x = 64, c1w = 582, c2x = 666, c2w = 350;
      drawCard(ctx, c1x, top, c1w, cardH);
      drawCard(ctx, c2x, top, c2w, cardH);

      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '4.3px');
      ctx.fillStyle = accent;
      ctx.fillText('ESTIMATED ACTIVE TIME', c1x + 36, top + 60);
      var timeText = fmtDuration(activity.estimatedActiveMs);
      var tfs = fitFont(ctx, timeText, c1w - 72, 118, 64, 900, FONT);
      setTracking(ctx, '-0.045em');
      setFont(ctx, 900, tfs, FONT);
      setTracking(ctx, '-0.045em');
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText(timeText, c1x + 36, top + 170);
      setTracking(ctx, '0px');
      setFont(ctx, 500, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.58)';
      drawWrapped(ctx, 'Joining activity timestamps and capping idle gaps at 10 minutes. This is an estimate, not a stopwatch.', c1x + 36, top + 198, c1w - 72, 32, 'left');

      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '4.3px');
      ctx.fillStyle = accent;
      ctx.fillText('ACTIVE DAYS', c2x + 34, top + 60);
      setTracking(ctx, '0px');
      var daysText = fmtInt(activity.activeDays);
      var dfs = fitFont(ctx, daysText, c2w - 68, 86, 56, 900, FONT);
      setTracking(ctx, '-0.04em');
      setFont(ctx, 900, dfs, FONT);
      ctx.fillStyle = accent;
      ctx.fillText(daysText, c2x + 34, top + 160);
      setTracking(ctx, '0px');
      setFont(ctx, 700, 26, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.62)';
      drawWrapped(ctx, 'days with at least one turn', c2x + 34, top + 202, c2w - 68, 33, 'left');

      // Heatmap card
      var heatTop = top + cardH + 26;
      var heatH = 276;
      var hx = 64, hw = 952;
      drawCard(ctx, hx, heatTop, hw, heatH);
      var heat = buildHeatmap(activity, S.aggregate);
      setFont(ctx, 800, 30, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText('Activity heatmap', hx + 34, heatTop + 58);
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText(heat.maxTurns > 0 ? 'peak ' + fmtInt(heat.maxTurns) + ' turns/day' : 'no dated turns', hx + hw - 34, heatTop + 58);
      ctx.textAlign = 'left';

      if (heat.cells.length > 0) {
        var cols = Math.ceil(heat.cells.length / 7);
        var gridX = 98, gridW = 884, gridTop = heatTop + 86;
        var cellW = (gridW - (cols - 1) * 2) / cols;
        var levels = [0.07, 0.26, 0.48, 0.72, 1];
        for (var i = 0; i < heat.cells.length; i += 1) {
          var cell = heat.cells[i];
          if (cell.empty) continue;
          var col = Math.floor(i / 7);
          var row = i % 7;
          var cxp = gridX + col * (cellW + 2);
          var cyp = gridTop + row * 17;
          ctx.save();
          if (cell.level === 4) {
            ctx.shadowColor = accent;
            ctx.shadowBlur = 10;
            ctx.fillStyle = accent;
          } else if (cell.level === 0) {
            ctx.fillStyle = 'rgba(255,255,255,.07)';
          } else {
            ctx.fillStyle = rgba(accent, levels[cell.level]);
          }
          roundRectPath(ctx, cxp, cyp, cellW, 14, 4);
          ctx.fill();
          ctx.restore();
        }
      } else {
        setFont(ctx, 700, 32, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.75)';
        ctx.fillText('No dated turns recorded for this period.', 98, heatTop + 140);
      }

      // Heat legend
      setFont(ctx, 600, 22, FONT);
      var lessW = ctx.measureText('Less').width;
      var moreW = ctx.measureText('More').width;
      var sw = 14, sg = 8;
      var legendTotal = lessW + sg + 5 * sw + 5 * sg + moreW;
      var lx = hx + hw - 34 - legendTotal;
      var legendMid = heatTop + 86 + 116 + 20 + 7;
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textBaseline = 'middle';
      ctx.fillText('Less', lx, legendMid + 1);
      lx += lessW + sg;
      for (var li = 0; li < 5; li += 1) {
        var lcol = li === 0 ? 'rgba(255,255,255,.07)' : li === 4 ? accent : rgba(accent, levels[li]);
        fillRound(ctx, lx, legendMid - 7, sw, sw, 4, lcol);
        lx += sw + sg;
      }
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.fillText('More', lx, legendMid + 1);
      ctx.textBaseline = 'alphabetic';

      // Months card
      var monthsTop = heatTop + heatH + 26;
      var monthsH = 324;
      drawCard(ctx, hx, monthsTop, hw, monthsH);
      var months = buildMonthSeries(activity, S.aggregate);
      setFont(ctx, 800, 30, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText(S.aggregate.all ? 'Last 12 months on record' : 'By month · ' + S.yearLabel, hx + 34, monthsTop + 58);
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText('turns per month', hx + hw - 34, monthsTop + 58);
      ctx.textAlign = 'left';
      if (months.length === 0) {
        setFont(ctx, 700, 34, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.75)';
        ctx.fillText('No monthly activity to chart yet.', 98, monthsTop + 170);
      } else {
        var maxMonth = 0;
        for (var mi = 0; mi < months.length; mi += 1) if (months[mi].turns > maxMonth) maxMonth = months[mi].turns;
        var areaX = 98, areaW = 884, n = months.length;
        var gap = 10;
        var colW = (areaW - (n - 1) * gap) / n;
        var areaTop = monthsTop + 76;
        var trackTop = areaTop + 30, trackH = 150;
        for (var mj = 0; mj < n; mj += 1) {
          var m = months[mj];
          var center = areaX + mj * (colW + gap) + colW / 2;
          setFont(ctx, 700, 20, FONT);
          ctx.textAlign = 'center';
          if (m.turns > 0) {
            ctx.fillStyle = 'rgba(247,248,252,.45)';
            ctx.fillText(fmtInt(m.turns), center, areaTop + 22);
          }
          var bh = m.turns > 0 && maxMonth > 0 ? Math.max(8, Math.round((m.turns / maxMonth) * trackH)) : 4;
          var bw = Math.min(54, colW * 0.92);
          var bx = center - bw / 2;
          var by = trackTop + trackH - bh;
          if (m.turns > 0 && maxMonth > 0) {
            roundRectPath(ctx, bx, by, bw, bh, [10, 10, 4, 4]);
            ctx.fillStyle = makeGrad(ctx, 0, by, 0, by + bh, [[0, accent], [1, accent2]]);
            ctx.fill();
          } else {
            fillRound(ctx, bx, by, bw, bh, 4, 'rgba(255,255,255,.12)');
          }
          setFont(ctx, 700, 21, FONT);
          ctx.fillStyle = 'rgba(247,248,252,.56)';
          ctx.fillText(m.label, center, trackTop + trackH + 30);
        }
        ctx.textAlign = 'left';
      }
      drawNote(ctx, 'Dates and hours use the local time zone of the machine that ran Copilot Wrapped.', monthsTop + monthsH + 26 + 20, 952);
    }

    function drawRecords(ctx, S) {
      var activity = S.activity;
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(ctx, '03 · Records', 'The days you *went all in.*', accent, accent2);
      var top = headerY + 10;
      var recH = 330;
      var cards = [
        { x: 64, k: 'LONGEST STREAK', number: fmtInt(activity.longestStreak ? activity.longestStreak.days : 0), unit: int(activity.longestStreak && activity.longestStreak.days) === 1 ? 'day' : 'days', meta: activity.longestStreak && int(activity.longestStreak.days) > 0 ? fmtDateRange(activity.longestStreak.start, activity.longestStreak.end) : 'No activity streak yet', accentNum: true },
        { x: 550, k: 'BIGGEST DAY', number: activity.busiestDay ? fmtInt(activity.busiestDay.turns) : '—', unit: 'turns', meta: activity.busiestDay ? fmtDateKey(activity.busiestDay.date) : 'No dated turns yet', accentNum: false },
      ];
      for (var i = 0; i < cards.length; i += 1) {
        var c = cards[i];
        var w = 466;
        drawCard(ctx, c.x, top, w, recH);
        setFont(ctx, 800, 25, FONT);
        setTracking(ctx, '3.75px');
        ctx.fillStyle = accent;
        ctx.fillText(c.k, c.x + 36, top + 64);
        setTracking(ctx, '0px');
        setFont(ctx, 800, 40, FONT);
        var unitW = ctx.measureText(c.unit).width;
        var numMax = w - 72 - unitW - 14;
        var ns = fitFont(ctx, c.number, numMax, 172, 84, 900, FONT);
        setTracking(ctx, '-0.06em');
        setFont(ctx, 900, ns, FONT);
        setTracking(ctx, '-0.06em');
        if (c.accentNum) {
          ctx.fillStyle = makeGrad(ctx, c.x + 36, top + 120, c.x + 36 + 360, top + 260, [[0.06, '#ffffff'], [0.6, accent], [1, accent2]]);
        } else {
          ctx.fillStyle = '#f7f8fc';
        }
        var numBase = top + 246;
        ctx.fillText(c.number, c.x + 36, numBase);
        var nw = ctx.measureText(c.number).width;
        setTracking(ctx, '0px');
        setFont(ctx, 800, 40, FONT);
        ctx.fillStyle = accent;
        ctx.fillText(c.unit, c.x + 36 + nw + 14, numBase);
        setFont(ctx, 600, 27, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.65)';
        ctx.fillText(c.meta, c.x + 36, top + 304);
      }

      // Marathon card
      var marTop = top + recH + 26;
      var mar = activity.marathonSession;
      var marH = mar ? 370 : 246;
      drawCard(ctx, 64, marTop, 952, marH);
      setFont(ctx, 800, 25, FONT);
      setTracking(ctx, '3.75px');
      ctx.fillStyle = accent;
      ctx.fillText('MARATHON SESSION', 64 + 40, marTop + 64);
      setTracking(ctx, '0px');
      if (mar) {
        var turnsText = fmtInt(mar.turns);
        setFont(ctx, 900, 112, FONT);
        setTracking(ctx, '-0.045em');
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(turnsText, 64 + 40, marTop + 190);
        var tw = ctx.measureText(turnsText).width;
        setTracking(ctx, '0px');
        setFont(ctx, 800, 40, FONT);
        ctx.fillStyle = accent;
        ctx.fillText('turns', 64 + 40 + tw + 14, marTop + 190);
        var meta = fmtDuration(mar.estimatedActiveMs) + ' estimated active · ' + fmtDuration(mar.durationMs) + ' tracked span';
        var ms = fitFont(ctx, meta, 872, 30, 20, 700, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.78)';
        ctx.fillText(meta, 64 + 40, marTop + 246);
        var sub = 'Source: ' + sourceLabel(mar.source) + (list(mar.models).length ? ' · Models: ' + list(mar.models).join(', ') : ' · No model names recorded');
        setFont(ctx, 600, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.55)';
        drawWrapped(ctx, sub, 64 + 40, marTop + 294, 872, 34, 'left');
      } else {
        setFont(ctx, 700, 30, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.78)';
        ctx.fillText('No timestamped sessions are available yet.', 64 + 40, marTop + 150);
        setFont(ctx, 600, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.55)';
        ctx.fillText('A marathon session appears once local logs include timestamped turns.', 64 + 40, marTop + 196);
      }
      drawNote(
        ctx,
        'Tracked span runs from the first to the last timestamp in the session. Estimated active time caps idle gaps at 10 minutes.',
        marTop + marH + 26 + 20,
        952
      );
    }

    function heroNameLayout(ctx, name, startSize, maxWidth) {
      var size = startSize;
      var lines = [];
      var text = String(name == null ? '' : name);
      for (; size >= 44; size -= 2) {
        setFont(ctx, 900, size, FONT);
        setTracking(ctx, '-0.04em');
        lines = wrapLines(ctx, text, maxWidth);
        if (lines.length <= 2) break;
      }
      if (size < 44) {
        size = 44;
        setFont(ctx, 900, size, FONT);
        setTracking(ctx, '-0.04em');
        lines = wrapLines(ctx, text, maxWidth);
      }
      setTracking(ctx, '0px');
      return { size: size, lines: lines.length ? lines : ['—'], lineH: size * 1.04 };
    }
    function drawHeroName(ctx, layout, x, nameTop, fill) {
      setFont(ctx, 900, layout.size, FONT);
      setTracking(ctx, '-0.04em');
      var baseline = nameTop + layout.size * 0.84;
      for (var i = 0; i < layout.lines.length; i += 1) {
        ctx.fillStyle = fill;
        ctx.fillText(layout.lines[i], x, baseline + i * layout.lineH);
      }
      setTracking(ctx, '0px');
    }
    function bottomNoteBaseline(ctx, text, maxWidth) {
      setFont(ctx, 500, 25, FONT);
      var lines = wrapLines(ctx, text, maxWidth || 952);
      var n = Math.max(1, lines.length);
      return { first: 1630 - (n - 1) * 34, prevBottom: 1584 - (n - 1) *34, lines: n };
    }

    function drawLineup(ctx, S, kind) {
      var isModels = kind === 'models';
      var items = isModels ? list(S.aggregate.models) : list(S.aggregate.projects);
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(
        ctx,
        isModels ? '04 · Models' : '05 · Projects',
        isModels ? 'Who did the *heavy lifting.*' : 'Where the work *happened.*',
        accent,
        accent2
      );
      var top = headerY + 10;
      if (items.length === 0) {
        var emptyTitle = isModels ? 'No model names were recorded for this period.' : 'No workspace attribution was recorded for this period.';
        var emptyNote = isModels
          ? 'Some new or partial session formats omit model attribution. Unknown values are shown as unavailable, never invented.'
          : 'Projects come from local working-directory and workspace metadata. Folderless chats are labeled Folderless.';
        setFont(ctx, 700, 34, FONT);
        var tLines = wrapLines(ctx, emptyTitle, 872);
        setFont(ctx, 500, 25, FONT);
        var nLines = wrapLines(ctx, emptyNote, 872);
        var h = 44 + tLines.length * 46 + 18 + nLines.length * 34 + 44;
        drawCard(ctx, 64, top, 952, h);
        setFont(ctx, 700, 34, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.75)';
        var ty = top + 44 + 34;
        for (var ti = 0; ti < tLines.length; ti += 1) ctx.fillText(tLines[ti], 104, ty + ti * 46);
        var ny = top + 44 + tLines.length * 46 + 18 + 25;
        setFont(ctx, 500, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.58)';
        for (var ni = 0; ni < nLines.length; ni += 1) ctx.fillText(nLines[ni], 104, ny + ni * 34);
        return;
      }
      var topItem = items[0];
      var footerNote = isModels
        ? 'Model attribution appears only where local logs recorded it. Lineup bars count attributed assistant turns.'
        : S.privacyPrivate
          ? 'Private mode: project names are replaced with stable Project A/B/C aliases. Paths are never included.'
          : 'Project names come from local workspace metadata. Only workspace-level names appear here — never full paths.';
      var bottom = bottomNoteBaseline(ctx, footerNote, 952);
      var heroX = 64, heroW = 952;
      var heroTop = top;
      var padX = 40;
      var labelBase = heroTop + 60;
      var nameTop = heroTop + 68;
      var nameVal = isModels ? topItem.name : topItem.displayName;
      var layout = heroNameLayout(ctx, nameVal, String(nameVal || '').length > (isModels ? 20 : 16) ? 82 : 96, heroW - padX * 2);
      var nameBottom = nameTop + layout.lines.length * layout.lineH;
      var metaBase = nameBottom + 14 + 28;
      var heroH = metaBase + 36 - heroTop;
      drawCard(ctx, heroX, heroTop, heroW, heroH);
      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '4.3px');
      ctx.fillStyle = accent;
      ctx.fillText(isModels ? 'TOP MODEL' : S.privacyPrivate ? 'TOP PROJECT · PRIVATE ALIAS' : 'TOP PROJECT', heroX + padX, labelBase);
      setTracking(ctx, '0px');
      var nameFill = isModels
        ? makeGrad(ctx, heroX + padX, nameTop, heroX + padX + 820, nameTop + 120, [[0.04, '#ffffff'], [0.62, accent], [1, accent2]])
        : '#f7f8fc';
      drawHeroName(ctx, layout, heroX + padX, nameTop, nameFill);
      if (isModels) {
        drawRuns(
          ctx,
          [
            { text: fmtInt(topItem.turns), color: accent, weight: 900 },
            { text: ' turns · ', color: 'rgba(247,248,252,.78)', weight: 700 },
            { text: fmtInt(topItem.sessions), color: accent, weight: 900 },
            { text: ' sessions', color: 'rgba(247,248,252,.78)', weight: 700 },
          ],
          heroX + padX,
          metaBase,
          { size: 36, weight: 700, maxWidth: heroW - padX * 2, min: 20 }
        );
      } else {
        drawRuns(
          ctx,
          [
            { text: fmtInt(topItem.sessions), color: accent, weight: 900 },
            { text: ' sessions · ', color: 'rgba(247,248,252,.78)', weight: 700 },
            { text: fmtInt(topItem.turns), color: accent, weight: 900 },
            { text: ' turns · ', color: 'rgba(247,248,252,.78)', weight: 700 },
            { text: fmtDuration(topItem.estimatedActiveMs), color: accent, weight: 900 },
            { text: ' estimated active', color: 'rgba(247,248,252,.78)', weight: 700 },
          ],
          heroX + padX,
          metaBase,
          { size: 36, weight: 700, maxWidth: heroW - padX * 2, min: 18 }
        );
      }

      // Lineup card
      var cardTop = heroTop + heroH + 26;
      var cardBottom = bottom.prevBottom;
      var cardH = Math.max(220, cardBottom - cardTop);
      drawCard(ctx, 64, cardTop, 952, cardH);
      setFont(ctx, 800, 29, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText(isModels ? 'Model lineup' : 'Project leaderboard', 64 + 36, cardTop + 58);
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText(isModels ? 'turns · sessions' : 'sessions · turns', 64 + 952 - 36, cardTop + 58);
      ctx.textAlign = 'left';

      var rows = items.slice(1, 7);
      var remaining = Math.max(0, items.length - 7);
      var rowsTop = cardTop + 84;
      var rowsBottom = cardBottom - 30 - (remaining > 0 ? 36 : 0);
      var rowH = 57, rowGap = 24;
      var totalRowsH = rows.length * rowH + Math.max(0, rows.length - 1) * rowGap;
      var maxMetric = 0;
      var maxSessions = 0;
      for (var mi = 0; mi < items.length; mi += 1) {
        maxMetric = Math.max(maxMetric, int(items[mi].turns));
        maxSessions = Math.max(maxSessions, int(items[mi].sessions));
      }
      if (rows.length === 0) {
        setFont(ctx, 600, 24, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.5)';
        ctx.textAlign = 'center';
        ctx.fillText('Only one ' + (isModels ? 'model' : 'project') + ' recorded so far.', 64 + 952 / 2, rowsTop + (rowsBottom - rowsTop) / 2);
        ctx.textAlign = 'left';
      } else {
        var startY = rowsTop + Math.max(0, (rowsBottom - rowsTop - totalRowsH) / 2);
        var innerX = 64 + 36, innerW = 952 - 72, rightX = 64 + 952 - 36;
        for (var ri = 0; ri < rows.length; ri += 1) {
          var it = rows[ri];
          var rowTop = startY + ri * (rowH + rowGap);
          var rowBase = rowTop + 29;
          var name = isModels ? String(it.name == null ? '' : it.name) : String(it.displayName == null ? '' : it.displayName);
          var mainText = fmtInt(isModels ? it.turns : it.sessions);
          var smallText = isModels ? 'turns · ' + fmtInt(it.sessions) + ' sessions' : 'sessions · ' + fmtInt(it.turns) + ' turns';
          setFont(ctx, 800, 28, FONT);
          var mainW = ctx.measureText(mainText).width;
          setFont(ctx, 600, 22, FONT);
          var smallW = ctx.measureText(smallText).width;
          var groupW = mainW + 8 + smallW;
          var gx = rightX - groupW;
          setFont(ctx, 800, 28, FONT);
          ctx.fillStyle = '#f7f8fc';
          ctx.textAlign = 'left';
          ctx.fillText(mainText, gx, rowBase);
          setFont(ctx, 600, 22, FONT);
          ctx.fillStyle = 'rgba(247,248,252,.52)';
          ctx.fillText(smallText, gx + mainW + 8, rowBase);
          drawFittedText(ctx, name, innerX, rowBase, innerW - groupW - 18, 700, 29, 'rgba(247,248,252,.9)');
          var barY = rowTop + 43;
          fillRound(ctx, innerX, barY, innerW, 14, 7, 'rgba(255,255,255,.11)');
          var metric = isModels ? int(it.turns) : int(it.sessions);
          var maxV = isModels ? maxMetric : maxSessions;
          var frac = barFrac(metric, maxV);
          if (frac > 0) {
            fillRound(ctx, innerX, barY, Math.max(6, Math.round(innerW * frac)), 14, 7, makeGrad(ctx, innerX, 0, innerX + innerW, 0, [[0, accent], [1, accent2]]));
          }
        }
      }
      if (remaining > 0) {
        setFont(ctx, 600, 24, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.5)';
        ctx.textAlign = 'left';
        ctx.fillText('+ ' + fmtInt(remaining) + ' more ' + (isModels ? 'models' : 'projects') + ' tracked', 64 + 36, cardBottom - 38);
      }
      setFont(ctx, 500, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      drawWrapped(ctx, footerNote, 64, bottom.first, 952, 34, 'left');
    }

    function layoutFilesChips(ctx, files) {
      var exts = list(files.extensions).slice(0, 8);
      var cats = list(files.categories).slice(0, 6);
      var chips = [];
      for (var i = 0; i < exts.length; i += 1) {
        chips.push({ label: '.' + String(exts[i].extension).replace(/^\./, ''), count: fmtInt(exts[i].count), mono: true });
      }
      for (var c = 0; c < cats.length; c += 1) chips.push({ label: String(cats[c].category), count: fmtInt(cats[c].count), mono: false });
      if (chips.length === 0) return { chips: [], rows: [], height: 0, cardH: 0 };
      var innerW = 952 - 68;
      var gap = 10;
      var chipH = 50;
      var rows = [];
      var cur = [];
      var curW = 0;
      for (var k = 0; k < chips.length; k += 1) {
        var ch = chips[k];
        setFont(ctx, ch.mono ? 700 : 700, ch.mono ? 23 : 25, ch.mono ? MONO : FONT);
        var lw = ctx.measureText(ch.label).width;
        setFont(ctx, 800, ch.mono ? 23 : 25, ch.mono ? MONO : FONT);
        var cw = ctx.measureText(ch.count).width;
        var w = 20 + lw + 10 + cw + 20;
        ch.width = w;
        if (curW > 0 && curW + gap + w > innerW) {
          rows.push(cur);
          cur = [];
          curW = 0;
        }
        cur.push(ch);
        curW += (cur.length > 1 ? gap : 0) + w;
      }
      if (cur.length) rows.push(cur);
      var cardH = 24 + 36 + 14 + rows.length * chipH + Math.max(0, rows.length - 1) * gap + 24;
      return { chips: chips, rows: rows, height: cardH, cardH: cardH, chipH: chipH, gap: gap };
    }
    function drawFilesCard(ctx, files, accent, y) {
      var lay = layoutFilesChips(ctx, files);
      if (lay.cardH === 0) return 0;
      drawCard(ctx, 64, y, 952, lay.cardH);
      setFont(ctx, 800, 30, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText('Files touched', 64 + 34, y + 24 + 27);
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText('by extension only · no paths', 64 + 952 - 34, y + 24 + 27);
      ctx.textAlign = 'left';
      var chipsTop = y + 24 + 36 + 14;
      for (var r = 0; r < lay.rows.length; r += 1) {
        var row = lay.rows[r];
        var cx = 64 + 34;
        var cy = chipsTop + r * (lay.chipH + lay.gap);
        for (var i = 0; i < row.length; i += 1) {
          var ch = row[i];
          fillRound(ctx, cx, cy, ch.width, lay.chipH, 25, 'rgba(255,255,255,.08)');
          strokeRound(ctx, cx + 0.5, cy + 0.5, ch.width - 1, lay.chipH - 1, 25, 'rgba(255,255,255,.14)', 1);
          var fam = ch.mono ? MONO : FONT;
          var size = ch.mono ? 23 : 25;
          setFont(ctx, 700, size, fam);
          ctx.fillStyle = 'rgba(247,248,252,.86)';
          ctx.textBaseline = 'middle';
          ctx.fillText(ch.label, cx + 20, cy + lay.chipH / 2 + 1);
          var lw = ctx.measureText(ch.label).width;
          setFont(ctx, 800, size, fam);
          ctx.fillStyle = accent;
          ctx.fillText(ch.count, cx + 20 + lw + 10, cy + lay.chipH / 2 + 1);
          ctx.textBaseline = 'alphabetic';
          cx += ch.width + lay.gap;
        }
      }
      return lay.cardH;
    }

    function drawTools(ctx, S) {
      var tools = list(S.aggregate.tools);
      var files = S.aggregate.files || { extensions: [], categories: [] };
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(ctx, '06 · Tools', 'The tools you *reached for.*', accent, accent2);
      var top = headerY + 10;
      var noteText = 'Success and failure counts appear only where the source explicitly recorded an outcome; missing outcomes are not treated as successes.';
      if (tools.length === 0) {
        setFont(ctx, 700, 34, FONT);
        var tLines = wrapLines(ctx, 'No tool calls were recorded in this period.', 872);
        setFont(ctx, 500, 25, FONT);
        var nLines = wrapLines(ctx, 'Tool names and outcomes appear only when local session logs explicitly include them.', 872);
        var emptyH = 44 + tLines.length * 46 + 18 + nLines.length * 34 + 44;
        drawCard(ctx, 64, top, 952, emptyH);
        setFont(ctx, 700, 34, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.75)';
        var ty = top + 44 + 34;
        for (var ti = 0; ti < tLines.length; ti += 1) ctx.fillText(tLines[ti], 104, ty + ti * 46);
        setFont(ctx, 500, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.58)';
        var ny = top + 44 + tLines.length * 46 + 18 + 25;
        for (var ni = 0; ni < nLines.length; ni += 1) ctx.fillText(nLines[ni], 104, ny + ni * 34);
        var fy = top + emptyH + 26;
        var fh = drawFilesCard(ctx, files, accent, fy);
        var noteFirst = (fh > 0 ? fy + fh : top + emptyH) + 26 + 20;
        setFont(ctx, 500, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.55)';
        drawWrapped(ctx, noteText, 64, noteFirst, 952, 34, 'left');
        return;
      }
      var topTool = tools[0];
      var outcome = outcomeText(topTool);
      var topFail = finite(topTool.failure) && topTool.failure > 0;
      var heroTop = top;
      var padX = 38;
      var labelBase = heroTop + 32 + 22;
      var nameTop = heroTop + 66;
      var layout = heroNameLayout(ctx, topTool.name, String(topTool.name || '').length > 18 ? 82 : 96, 952 - padX * 2);
      var nameBottom = nameTop + layout.lines.length * layout.lineH;
      var outcomeBase = nameBottom + 10 + 25;
      var heroH = outcomeBase + 32 + 4 - heroTop;
      drawCard(ctx, 64, heroTop, 952, heroH);
      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '4.3px');
      ctx.fillStyle = accent;
      ctx.fillText('MOST-USED TOOL', 64 + padX, labelBase);
      setTracking(ctx, '0px');
      drawHeroName(ctx, layout, 64 + padX, nameTop, makeGrad(ctx, 64 + padX, nameTop, 64 + padX + 820, nameTop + 120, [[0.04, '#ffffff'], [0.62, accent], [1, accent2]]));
      setFont(ctx, 700, 25, FONT);
      ctx.fillStyle = topFail ? '#ffb3b3' : '#b9ffd6';
      ctx.fillText(fmtInt(topTool.count) + ' calls · ' + outcome, 64 + padX, outcomeBase);

      var bottom = bottomNoteBaseline(ctx, noteText, 952);
      var filesLay = layoutFilesChips(ctx, files);
      var filesH = filesLay.cardH;
      var lineupTop = heroTop + heroH + 26;
      var filesTop = 0;
      var lineupBottom;
      if (filesH > 0) {
        filesTop = bottom.prevBottom - filesH;
        lineupBottom = filesTop - 26;
      } else {
        lineupBottom = bottom.prevBottom;
      }
      var lineupH = Math.max(200, lineupBottom - lineupTop);
      drawCard(ctx, 64, lineupTop, 952, lineupH);
      setFont(ctx, 800, 29, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText('Toolbox leaderboard', 64 + 36, lineupTop + 58);
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText('calls', 64 + 952 - 36, lineupTop + 58);
      ctx.textAlign = 'left';

      var rows = tools.slice(1, 6);
      var remaining = Math.max(0, tools.length - 6);
      var rowsTop = lineupTop + 84;
      var rowsBottom = lineupTop + lineupH - 30 - (remaining > 0 ? 36 : 0);
      var rowH = 57, rowGap = 24;
      var totalRowsH = rows.length * rowH + Math.max(0, rows.length - 1) * rowGap;
      var maxCount = 0;
      for (var m = 0; m < tools.length; m += 1) maxCount = Math.max(maxCount, int(tools[m].count));
      if (rows.length === 0) {
        setFont(ctx, 600, 24, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.5)';
        ctx.textAlign = 'center';
        ctx.fillText('Only one tool recorded so far.', 64 + 952 / 2, rowsTop + (rowsBottom - rowsTop) / 2);
        ctx.textAlign = 'left';
      } else {
        var startY = rowsTop + Math.max(0, (rowsBottom - rowsTop - totalRowsH) / 2);
        var innerX = 64 + 36, innerW = 952 - 72, rightX = 64 + 952 - 36;
        for (var ri = 0; ri < rows.length; ri += 1) {
          var t = rows[ri];
          var rowTop = startY + ri * (rowH + rowGap);
          var rowBase = rowTop + 29;
          var mainText = fmtInt(t.count);
          var fail = finite(t.failure) && t.failure > 0;
          var ok = finite(t.success) && t.success > 0;
          var outColor = fail ? '#ffb3b3' : ok ? '#a8f3c6' : 'rgba(247,248,252,.5)';
          setFont(ctx, 800, 28, FONT);
          var mainW = ctx.measureText(mainText).width;
          setFont(ctx, 600, 22, FONT);
          var prefix = 'calls · ';
          var outTxt = outcomeText(t);
          var pw = ctx.measureText(prefix).width;
          var ow = ctx.measureText(outTxt).width;
          var groupW = mainW + 8 + pw + ow;
          var gx = rightX - groupW;
          setFont(ctx, 800, 28, FONT);
          ctx.fillStyle = '#f7f8fc';
          ctx.fillText(mainText, gx, rowBase);
          setFont(ctx, 600, 22, FONT);
          ctx.fillStyle = 'rgba(247,248,252,.52)';
          ctx.fillText(prefix, gx + mainW + 8, rowBase);
          ctx.fillStyle = outColor;
          ctx.fillText(outTxt, gx + mainW + 8 + pw, rowBase);
          drawFittedText(ctx, String(t.name == null ? '' : t.name), innerX, rowBase, innerW - groupW - 18, 700, 29, 'rgba(247,248,252,.9)');
          var barY = rowTop + 43;
          fillRound(ctx, innerX, barY, innerW, 14, 7, 'rgba(255,255,255,.11)');
          var frac = barFrac(int(t.count), maxCount);
          if (frac > 0) {
            fillRound(ctx, innerX, barY, Math.max(6, Math.round(innerW * frac)), 14, 7, makeGrad(ctx, innerX, 0, innerX + innerW, 0, [[0, accent], [1, accent2]]));
          }
        }
      }
      if (remaining > 0) {
        setFont(ctx, 600, 24, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.5)';
        ctx.fillText('+ ' + fmtInt(remaining) + ' more tools tracked', 64 + 36, lineupBottom - 38);
      }
      if (filesH > 0) drawFilesCard(ctx, files, accent, filesTop);
      setFont(ctx, 500, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      drawWrapped(ctx, noteText, 64, bottom.first, 952, 34, 'left');
    }

    function drawPeak(ctx, S) {
      var activity = S.activity;
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(ctx, '07 · Prime time', 'When your *best ideas* clock in.', accent, accent2);
      var top = headerY + 10;
      var rawHours = list(activity.hours);
      var hours = [];
      for (var hi = 0; hi < 24; hi += 1) hours.push(finite(rawHours[hi]) ? rawHours[hi] : 0);
      var maxHour = 0;
      for (var hm = 0; hm < 24; hm += 1) maxHour = Math.max(maxHour, hours[hm]);
      var peak = activity.primeHour && Number.isInteger(activity.primeHour.hour) ? activity.primeHour.hour : null;
      var clockX = 230, clockY = top, clockW = 620, clockH = 600;
      var cx = clockX + clockW / 2, cy = clockY + clockH / 2;
      // glow
      var glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 190);
      glow.addColorStop(0, rgba(accent, 0.24));
      glow.addColorStop(0.68, rgba(accent, 0));
      glow.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 190, 0, Math.PI * 2);
      ctx.fill();
      // ring
      ctx.strokeStyle = 'rgba(255,255,255,.1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 230, 0, Math.PI * 2);
      ctx.stroke();
      // cardinal labels
      setFont(ctx, 800, 23, FONT);
      setTracking(ctx, '1.4px');
      ctx.fillStyle = 'rgba(247,248,252,.45)';
      ctx.textAlign = 'center';
      ctx.fillText('12a', cx, clockY + 34);
      ctx.fillText('12p', cx, clockY + clockH - 14);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('6a', clockX + clockW - 2, cy);
      ctx.textAlign = 'left';
      ctx.fillText('6p', clockX + 2, cy);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      setTracking(ctx, '0px');
      // ticks
      for (var h = 0; h < 24; h += 1) {
        var turns = hours[h];
        var len = turns > 0 && maxHour > 0 ? 20 + Math.round((turns / maxHour) * 100) : 8;
        var rad = ((h * 15 - 90) * Math.PI) / 180;
        var dirX = Math.cos(rad), dirY = Math.sin(rad);
        var r1 = 148, r2 = 148 + len;
        var x1 = cx + dirX * r1, y1 = cy + dirY * r1;
        var x2 = cx + dirX * r2, y2 = cy + dirY * r2;
        ctx.save();
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        if (h === peak) {
          var tg = ctx.createLinearGradient(x1, y1, x2, y2);
          tg.addColorStop(0, accent);
          tg.addColorStop(1, '#ffffff');
          ctx.strokeStyle = tg;
          ctx.shadowColor = accent;
          ctx.shadowBlur = 26;
        } else if (turns > 0) {
          ctx.strokeStyle = mixHex(accent, '#ffffff', 0.58);
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,.16)';
        }
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      }
      // center text
      ctx.textAlign = 'center';
      setFont(ctx, 800, 22, FONT);
      setTracking(ctx, '3.96px');
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      if (peak !== null && activity.primeHour) {
        ctx.fillText('PEAK HOUR', cx, cy - 58);
        setTracking(ctx, '-0.045em');
        var timeText = fmtHour(peak);
        var ts = fitFont(ctx, timeText, 380, 108, 48, 900, FONT);
        setTracking(ctx, '-0.045em');
        setFont(ctx, 900, ts, FONT);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(timeText, cx, cy + 42);
        setTracking(ctx, '0px');
        setFont(ctx, 700, 31, FONT);
        ctx.fillStyle = accent;
        ctx.fillText(fmtInt(activity.primeHour.turns) + ' turns', cx, cy + 88);
      } else {
        ctx.fillText('PRIME TIME', cx, cy - 52);
        setTracking(ctx, '-0.02em');
        setFont(ctx, 900, 54, FONT);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText('No timed turns', cx, cy + 20);
        setTracking(ctx, '0px');
        setFont(ctx, 700, 31, FONT);
        ctx.fillStyle = accent;
        ctx.fillText('Hourly timestamps unavailable', cx, cy + 68);
      }
      ctx.textAlign = 'left';

      // weekday bars
      var weekdays = WEEKDAYS.map(function (name, i) {
        var found = null;
        var src = list(activity.weekdays);
        for (var k = 0; k < src.length; k += 1) {
          if (src[k] && int(src[k].index) === i) {
            found = src[k];
            break;
          }
        }
        return { name: name, index: i, turns: found ? int(found.turns) : 0 };
      });
      var maxDay = 0;
      for (var wd = 0; wd < weekdays.length; wd += 1) maxDay = Math.max(maxDay, weekdays[wd].turns);
      var busyIndex =
        activity.busiestWeekday && Number.isInteger(activity.busiestWeekday.index)
          ? activity.busiestWeekday.index
          : weekdays.findIndex(function (w) {
              return w.turns === maxDay && maxDay > 0;
            });
      var busyName = '';
      if (busyIndex >= 0) busyName = weekdays[busyIndex] ? weekdays[busyIndex].name : (activity.busiestWeekday && activity.busiestWeekday.weekday) || '';
      var cardTop = clockY + clockH + 18;
      var cardH = 300;
      drawCard(ctx, 64, cardTop, 952, cardH);
      setFont(ctx, 800, 29, FONT);
      ctx.fillStyle = accent;
      ctx.fillText('Busiest weekday', 64 + 36, cardTop + 56);
      ctx.textAlign = 'right';
      ctx.fillStyle = busyName ? accent : 'rgba(247,248,252,.55)';
      ctx.fillText(busyName || 'No weekday data', 64 + 952 - 36, cardTop + 56);
      ctx.textAlign = 'left';

      var barsX = 64 + 36, barsW = 952 - 72;
      var colW = (barsW - 6 * 14) / 7;
      var barBottom = cardTop + 235;
      var nameBase = cardTop + 266;
      for (var w = 0; w < 7; w += 1) {
        var day = weekdays[w];
        var center = barsX + w * (colW + 14) + colW / 2;
        var barH = maxDay > 0 && day.turns > 0 ? Math.max(10, Math.round((day.turns / maxDay) * 120)) : 4;
        var busy = w === busyIndex && maxDay > 0;
        var bw = 70;
        var by = barBottom - barH;
        ctx.save();
        if (busy) {
          ctx.shadowColor = rgba(accent, 0.45);
          ctx.shadowBlur = 30;
          roundRectPath(ctx, center - bw / 2, by, bw, barH, [12, 12, 5, 5]);
          ctx.fillStyle = makeGrad(ctx, 0, by, 0, barBottom, [[0, accent], [1, accent2]]);
        } else {
          roundRectPath(ctx, center - bw / 2, by, bw, barH, [12, 12, 5, 5]);
          ctx.fillStyle = 'rgba(255,255,255,.12)';
        }
        ctx.fill();
        ctx.restore();
        setFont(ctx, 700, 21, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.45)';
        ctx.textAlign = 'center';
        if (day.turns > 0) ctx.fillText(fmtInt(day.turns), center, by - 15);
        setFont(ctx, 800, 25, FONT);
        ctx.fillStyle = busy ? accent : 'rgba(247,248,252,.6)';
        ctx.fillText(day.name, center, nameBase);
      }
      ctx.textAlign = 'left';
      drawNote(
        ctx,
        'Local time on the machine that generated this story. Timestamps are never rounded into a different hour just to fill the clock.',
        cardTop + cardH + 26 + 20,
        952
      );
    }

    function drawTokens(ctx, S) {
      var accent = S.accent;
      var accent2 = S.accent2;
      var headerY = drawHeader(ctx, '08 · Tokens & cost', 'The tokens that *added up.*', accent, accent2);
      var top = headerY + 10;
      var cost = S.cost;
      var heroTop = top;
      var heroBottom;
      if (cost) {
        var costCardH = 264;
        drawCard(ctx, 64, heroTop, 952, costCardH);
        setFont(ctx, 800, 24, FONT);
        setTracking(ctx, '4.3px');
        ctx.fillStyle = accent;
        ctx.fillText('ESTIMATED COST', 64 + 38, heroTop + 56);
        setTracking(ctx, '0px');
        var costText = fmtCost(cost);
        var cs = fitFont(ctx, costText, 876, 116, 56, 900, FONT);
        setTracking(ctx, '-0.045em');
        setFont(ctx, 900, cs, FONT);
        setTracking(ctx, '-0.045em');
        ctx.fillStyle = makeGrad(ctx, 64 + 38, heroTop + 80, 64 + 38 + 800, heroTop + 200, [[0.06, '#ffffff'], [0.62, accent], [1, accent2]]);
        ctx.fillText(costText, 64 + 38, heroTop + 170);
        setTracking(ctx, '0px');
        setFont(ctx, 500, 25, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.58)';
        drawWrapped(
          ctx,
          'Local price table ' + String(cost.priceTableVersion || 'unversioned') + ' · ' + String(cost.currency || 'USD') + ' · estimated from token counters, not a bill.',
          64 + 38,
          heroTop + 204,
          876,
          32,
          'left'
        );
        heroBottom = heroTop + costCardH;
      } else {
        heroBottom = drawCallout(
          ctx,
          'Cost omitted: a complete local price table and complete input and output counters are both required. Unsupported cost is never guessed.',
          64,
          heroTop,
          952
        );
      }
      var tokenLabels = {
        input: 'INPUT TOKENS',
        output: 'OUTPUT TOKENS',
        cacheRead: 'CACHE READS',
        cacheWrite: 'CACHE WRITES',
        reasoning: 'REASONING TOKENS',
      };
      var cards = [];
      var fields = list(S.tokenSlide && S.tokenSlide.fields);
      for (var i = 0; i < fields.length; i += 1) {
        var field = fields[i];
        if (!tokenLabels[field]) continue;
        var avail = (S.metricAvailability && S.metricAvailability[field]) || 'unavailable';
        if (avail === 'unavailable') continue;
        cards.push({ label: tokenLabels[field], value: S.usage ? S.usage[field] : undefined, unit: 'tokens', avail: avail });
      }
      var reqAvail = (S.metricAvailability && S.metricAvailability.requestCount) || 'unavailable';
      if (reqAvail !== 'unavailable' && finite(S.usage ? S.usage.requestCount : undefined)) {
        cards.push({ label: 'API REQUESTS', value: S.usage.requestCount, unit: 'requests recorded', avail: reqAvail });
      }
      var gridTop = heroBottom + 20;
      var cardW = 466, cardH = 188, colGap = 20, rowGap = 20;
      for (var c = 0; c < cards.length; c += 1) {
        var card = cards[c];
        var col = c % 2;
        var row = Math.floor(c / 2);
        var x = col === 0 ? 64 : 64 + cardW + colGap;
        var y = gridTop + row * (cardH + rowGap);
        drawCard(ctx, x, y, cardW, cardH);
        setFont(ctx, 800, 24, FONT);
        setTracking(ctx, '3.12px');
        ctx.fillStyle = 'rgba(247,248,252,.62)';
        ctx.fillText(card.label, x + 32, y + 52);
        setTracking(ctx, '0px');
        var valText = fmtTokens(card.value);
        var vs = fitFont(ctx, valText, cardW - 64, 66, 32, 900, FONT);
        setTracking(ctx, '-0.035em');
        setFont(ctx, 900, vs, FONT);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(valText, x + 32, y + 122);
        setTracking(ctx, '0px');
        ctx.textBaseline = 'middle';
        setFont(ctx, 600, 23, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.48)';
        ctx.fillText(card.unit, x + 32, y + 155);
        ctx.textBaseline = 'alphabetic';
        var recorded = card.avail === 'available';
        drawPill(ctx, recorded ? 'Recorded' : 'Partial', x + cardW - 32, y + 135, 40, {
          align: 'right',
          size: 20,
          weight: 800,
          padX: 18,
          bg: recorded ? 'rgba(124,242,176,.13)' : 'rgba(255,184,77,.15)',
          border: recorded ? 'rgba(124,242,176,.4)' : 'rgba(255,184,77,.45)',
          color: recorded ? '#b9ffd6' : '#ffd391',
        });
      }
      var rows = Math.ceil(cards.length / 2);
      var gridH = rows > 0 ? rows * cardH + (rows - 1) * rowGap : 0;
      var noteY = gridTop + gridH + 26 + 20;
      if (cards.length === 0) noteY = gridTop + 20;
      setFont(ctx, 500, 25, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      drawWrapped(
        ctx,
        'Only counters actually recorded in local logs are shown. “Partial” means some sessions did not record that field; missing values are never treated as zero.',
        64,
        noteY,
        952,
        34,
        'left'
      );
    }

    function layoutPills(ctx, labels, maxWidth, size, weight, padX, height, gapX, gapY) {
      var rows = [];
      var cur = [];
      var curW = 0;
      for (var i = 0; i < labels.length; i += 1) {
        var text = String(labels[i]);
        setFont(ctx, weight, size, FONT);
        var w = ctx.measureText(text).width + padX * 2;
        if (curW > 0 && curW + gapX + w > maxWidth) {
          rows.push(cur);
          cur = [];
          curW = 0;
        }
        cur.push({ text: text, width: w });
        curW += (cur.length > 1 ? gapX : 0) + w;
      }
      if (cur.length) rows.push(cur);
      var heightTotal = rows.length * height + Math.max(0, rows.length - 1) * gapY;
      return { rows: rows, height: heightTotal };
    }
    function drawPillsFlow(ctx, lay, x, y, height, gapX, gapY, opts) {
      for (var r = 0; r < lay.rows.length; r += 1) {
        var cx = x;
        var cy = y + r * (height + gapY);
        for (var i = 0; i < lay.rows[r].length; i += 1) {
          var p = lay.rows[r][i];
          drawPill(ctx, p.text, cx, cy, height, opts);
          cx += p.width + gapX;
        }
      }
    }

    function drawPersonality(ctx, S) {
      var p = S.personality || {};
      var labels = p.labels || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      var hasTokens = !!(S.aggregate.cost || (S.tokenSlide && S.tokenSlide.supported));
      var stepNo = finite(S.stepNo) && S.stepNo > 0 ? S.stepNo : hasTokens ? 9 : 8;
      drawEyebrow(ctx, pad2(stepNo) + ' · Your Copilot personality', accent);
      var cardTop = 244;
      var padX = 44, padTop = 40;
      var innerX = 64 + padX, innerW = 952 - padX * 2;
      var cursor = cardTop + padTop;

      // kicker
      setFont(ctx, 800, 26, FONT);
      setTracking(ctx, '5.2px');
      var kicker = 'YOU ARE…';
      var kickerBase = cursor + 20;
      cursor += 26 + 22;

      // Titles
      var titleLines = [];
      var timeLabel = labels.time || '';
      var sourceTxt = labels.source || '';
      if (timeLabel || sourceTxt) {
        if (timeLabel) {
          var s1 = fitFont(ctx, timeLabel, innerW, 108, 48, 900, FONT);
          setTracking(ctx, '-0.045em');
          titleLines.push({ text: timeLabel, size: s1, gradient: false });
          setTracking(ctx, '0px');
        }
        if (sourceTxt) {
          var s2 = fitFont(ctx, sourceTxt, innerW, 108, 48, 900, FONT);
          setTracking(ctx, '-0.045em');
          titleLines.push({ text: sourceTxt, size: s2, gradient: true });
          setTracking(ctx, '0px');
        }
      } else {
        var title = p.title || 'The Local Builder';
        var s3 = fitFont(ctx, title, innerW, 108, 48, 900, FONT);
        setTracking(ctx, '-0.045em');
        titleLines.push({ text: title, size: s3, gradient: true });
        setTracking(ctx, '0px');
      }
      setTracking(ctx, '5.2px');
      ctx.fillStyle = accent;
      ctx.fillText(kicker, innerX, kickerBase);
      setTracking(ctx, '0px');
      for (var ti = 0; ti < titleLines.length; ti += 1) {
        var tl = titleLines[ti];
        setFont(ctx, 900, tl.size, FONT);
        setTracking(ctx, '-0.045em');
        var tBase = cursor + tl.size * 0.84;
        ctx.fillStyle = tl.gradient
          ? makeGrad(ctx, innerX, cursor, innerX + innerW, cursor + tl.size, [[0, accent], [1, accent2]])
          : '#f7f8fc';
        ctx.fillText(tl.text, innerX, tBase);
        cursor += tl.size * 1.0 + 2;
      }
      cursor += 20;

      // Blurb
      var blurb = p.blurb || 'Your Copilot story is still being written.';
      setFont(ctx, 500, 36, FONT);
      var blurbLines = wrapLines(ctx, blurb, innerW);
      ctx.fillStyle = 'rgba(247,248,252,.8)';
      for (var bi = 0; bi < blurbLines.length; bi += 1) ctx.fillText(blurbLines[bi], innerX, cursor + 34 + bi * 49);
      cursor += blurbLines.length * 49 + 22;

      // Traits
      var traitLabels = [];
      if (labels.tools) traitLabels.push(labels.tools + ' instincts');
      var rawTraits = list(p.traits);
      for (var tr = 0; tr < rawTraits.length; tr += 1) traitLabels.push(String(rawTraits[tr]));
      var traitLay = layoutPills(ctx, traitLabels, innerW, 27, 700, 24, 58, 12, 12);
      drawPillsFlow(ctx, traitLay, innerX, cursor, 58, 12, 12, {
        size: 27,
        weight: 700,
        padX: 24,
        bg: 'rgba(255,255,255,.08)',
        border: 'rgba(255,255,255,.16)',
        color: 'rgba(247,248,252,.9)',
      });
      cursor += traitLay.height;
      var cardH = cursor + padTop - cardTop;

      // Card background
      drawCard(ctx, 64, cardTop, 952, cardH, {
        radius: 36,
        fill: makeGrad(ctx, 64, cardTop, 64 + 952, cardTop + cardH, [[0, 'rgba(255,255,255,.10)'], [1, 'rgba(255,255,255,.045)']]),
        stroke: 'rgba(255,255,255,.16)',
      });
      // re-draw contents on top of card fill: easiest is card fill drawn before content; so redo? Instead draw card background before text.
      // The content above was drawn before the card fill; to keep it visible we draw the card background earlier.
      // (See drawPersonality wrapper below: card is drawn first.)
      return cardH;
    }

    function drawPersonalityFull(ctx, S) {
      var p = S.personality || {};
      var labels = p.labels || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      var hasTokens = !!(S.aggregate.cost || (S.tokenSlide && S.tokenSlide.supported));
      var stepNo = finite(S.stepNo) && S.stepNo > 0 ? S.stepNo : hasTokens ? 9 : 8;
      drawEyebrow(ctx, pad2(stepNo) + ' · Your Copilot personality', accent);
      var cardTop = 244;
      var padX = 44, padTop = 40;
      var innerX = 64 + padX, innerW = 952 - padX * 2;
      var cursor = cardTop + padTop;
      var timeLabel = labels.time || '';
      var sourceTxt = labels.source || '';
      var titleLines = [];
      if (timeLabel || sourceTxt) {
        if (timeLabel) {
          var s1 = fitFont(ctx, timeLabel, innerW, 108, 48, 900, FONT);
          titleLines.push({ text: timeLabel, size: s1, gradient: false });
        }
        if (sourceTxt) {
          var s2 = fitFont(ctx, sourceTxt, innerW, 108, 48, 900, FONT);
          titleLines.push({ text: sourceTxt, size: s2, gradient: true });
        }
      } else {
        var title = p.title || 'The Local Builder';
        var s3 = fitFont(ctx, title, innerW, 108, 48, 900, FONT);
        titleLines.push({ text: title, size: s3, gradient: true });
      }
      cursor += 26 + 22;
      for (var ti = 0; ti < titleLines.length; ti += 1) cursor += titleLines[ti].size * 1.0 + 2;
      cursor += 20;
      var blurb = p.blurb || 'Your Copilot story is still being written.';
      setFont(ctx, 500, 36, FONT);
      var blurbLines = wrapLines(ctx, blurb, innerW);
      cursor += blurbLines.length * 49 + 22;
      var traitLabels = [];
      if (labels.tools) traitLabels.push(labels.tools + ' instincts');
      var rawTraits = list(p.traits);
      for (var tr = 0; tr < rawTraits.length; tr += 1) traitLabels.push(String(rawTraits[tr]));
      var traitLay = layoutPills(ctx, traitLabels, innerW, 27, 700, 24, 58, 12, 12);
      cursor += traitLay.height;
      var cardH = cursor + padTop - cardTop;

      drawCard(ctx, 64, cardTop, 952, cardH, {
        radius: 36,
        fill: makeGrad(ctx, 64, cardTop, 64 + 952, cardTop + cardH, [[0, 'rgba(255,255,255,.10)'], [1, 'rgba(255,255,255,.045)']]),
        stroke: 'rgba(255,255,255,.16)',
      });
      // glow inside clipped card
      ctx.save();
      roundRectPath(ctx, 64, cardTop, 952, cardH, 36);
      ctx.clip();
      var glow = ctx.createRadialGradient(64 + 952 - 70, cardTop + 50, 0, 64 + 952 - 70, cardTop + 50, 210);
      glow.addColorStop(0, rgba(accent2, 0.25));
      glow.addColorStop(0.5, rgba(accent2, 0.10));
      glow.addColorStop(1, rgba(accent2, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(64, cardTop, 952, cardH);
      ctx.restore();

      var yy = cardTop + padTop;
      setFont(ctx, 800, 26, FONT);
      setTracking(ctx, '5.2px');
      ctx.fillStyle = accent;
      ctx.fillText('YOU ARE…', innerX, yy + 20);
      setTracking(ctx, '0px');
      yy += 26 + 22;
      for (var t = 0; t < titleLines.length; t += 1) {
        var tl = titleLines[t];
        setFont(ctx, 900, tl.size, FONT);
        setTracking(ctx, '-0.045em');
        ctx.fillStyle = tl.gradient
          ? makeGrad(ctx, innerX, yy, innerX + innerW, yy + tl.size, [[0, accent], [1, accent2]])
          : '#f7f8fc';
        ctx.fillText(tl.text, innerX, yy + tl.size * 0.84);
        yy += tl.size * 1.0 + 2;
      }
      setTracking(ctx, '0px');
      yy += 20;
      setFont(ctx, 500, 36, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.8)';
      for (var bi = 0; bi < blurbLines.length; bi += 1) ctx.fillText(blurbLines[bi], innerX, yy + 34 + bi * 49);
      yy += blurbLines.length * 49 + 22;
      drawPillsFlow(ctx, traitLay, innerX, yy, 58, 12, 12, {
        size: 27,
        weight: 700,
        padX: 24,
        bg: 'rgba(255,255,255,.08)',
        border: 'rgba(255,255,255,.16)',
        color: 'rgba(247,248,252,.9)',
      });
      yy += traitLay.height;

      setFont(ctx, 500, 26, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      drawWrapped(
        ctx,
        'Deterministic and rule-based: this reading is built only from the aggregates in this story, with no AI model asked to guess who you are. In private mode the same traits are computed from aliases and counts, never names.',
        64,
        cardTop + cardH + 26 + 28,
        952,
        36,
        'left'
      );
    }

    function statCardLayout(ctx, label, value, accentFlag) {
      setFont(ctx, 900, 40, FONT);
      setTracking(ctx, '-0.025em');
      var maxW = 372;
      var lines = wrapLines(ctx, String(value), maxW);
      var size = 40;
      if (lines.length > 1) {
        size = fitFont(ctx, String(value), maxW, 40, 24, 900, FONT);
        setTracking(ctx, '-0.025em');
        lines = wrapLines(ctx, String(value), maxW);
      }
      setTracking(ctx, '0px');
      var valueLineH = size * 1.15;
      var height = 24 + 25 + 8 + lines.length * valueLineH + 24;
      return { label: label, value: lines, valueSize: size, valueLineH: valueLineH, height: height, accent: accentFlag };
    }
    function drawStatCard(ctx, lay, x, y, w) {
      fillRound(ctx, x, y, w, lay.height, 26, 'rgba(255,255,255,.065)');
      strokeRound(ctx, x + 0.5, y + 0.5, w - 1, lay.height - 1, 26, 'rgba(255,255,255,.11)', 1);
      setFont(ctx, 800, 21, FONT);
      setTracking(ctx, '2.94px');
      ctx.fillStyle = 'rgba(247,248,252,.52)';
      ctx.fillText(lay.label, x + 26, y + 24 + 16);
      setTracking(ctx, '0px');
      setFont(ctx, 900, lay.valueSize, FONT);
      setTracking(ctx, '-0.025em');
      ctx.fillStyle = lay.accent ? '#b8ff3d' : '#f7f8fc';
      var firstBase = y + 24 + 25 + 8 + lay.valueSize * 0.86;
      for (var i = 0; i < lay.value.length; i += 1) ctx.fillText(lay.value[i], x + 26, firstBase + i * lay.valueLineH);
      setTracking(ctx, '0px');
    }

    function drawSummary(ctx, S) {
      var a = S.aggregate;
      var totals = S.totals;
      var activity = S.activity;
      var persona = S.personality || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      drawEyebrow(ctx, 'Your wrap-up', accent);
      var cardTop = 232;
      var x = 64, w = 952;
      var padX = 44, padTop = 46;
      var innerX = x + padX, innerW = w - padX * 2;
      var topModel = a.topModel;
      var topTool = a.topTool;
      var primeHour = activity.primeHour;
      var busyWeekday = activity.busiestWeekday;
      var primeText =
        primeHour && Number.isInteger(primeHour.hour)
          ? fmtHour(primeHour.hour) + (busyWeekday && busyWeekday.weekday ? ' · ' + busyWeekday.weekday : '')
          : 'Not recorded';
      var name = a.name || 'My year with Copilot';
      setFont(ctx, 900, 72, FONT);
      setTracking(ctx, '-0.035em');
      var nameLines = wrapLines(ctx, String(name), innerW);
      setTracking(ctx, '0px');
      setFont(ctx, 600, 31, FONT);
      var subText = fmtInt(totals.sessions) + ' sessions · ' + fmtInt(totals.turns) + ' turns · ' + fmtInt(activity.activeDays) + ' active days';
      var subLines = wrapLines(ctx, subText, innerW);

      var stats = [
        statCardLayout(ctx, 'TOP MODEL', topModel && topModel.name ? topModel.name : 'Not recorded', false),
        statCardLayout(ctx, 'TOP TOOL', topTool && topTool.name ? topTool.name : 'Not recorded', false),
        statCardLayout(ctx, 'ESTIMATED ACTIVE', fmtDuration(activity.estimatedActiveMs), true),
        statCardLayout(ctx, 'PRIME TIME', primeText, false),
      ];
      setFont(ctx, 800, 33, FONT);
      var personaTitle = String(persona.title || '');
      var personaLines = personaTitle ? wrapLines(ctx, personaTitle, innerW - 52) : [];
      var personaH = personaLines.length ? 22 + 25 + 6 + personaLines.length * 43 + 22 : 0;
      var synthText = a.syntheticLabel || 'Synthetic demo data — not real activity';
      setFont(ctx, 800, 24, FONT);
      var synthLines = S.synthetic ? wrapLines(ctx, synthText, innerW - 40) : [];
      var synthH = synthLines.length ? 14 + synthLines.length * 32 + 14 : 0;

      // Compute card height
      var rel = padTop;
      rel += 46 + 22; // top row + gap
      rel += nameLines.length * 73.5 + 22;
      rel += subLines.length * 42 + 22 + 4;
      var row1H = Math.max(stats[0].height, stats[1].height);
      var row2H = Math.max(stats[2].height, stats[3].height);
      rel += row1H + 16 + row2H + 22;
      if (personaH > 0) rel += personaH + 22;
      if (synthH > 0) rel += synthH + 22;
      rel += 14 + 31 + 46;
      var cardH = rel;
      var cardBottom = cardTop + cardH;

      // Card background & border
      ctx.save();
      roundRectPath(ctx, x, cardTop, w, cardH, 44);
      ctx.clip();
      ctx.fillStyle = makeGrad(ctx, x + w, cardTop, x, cardBottom, [[0, '#141a35'], [0.58, '#0a0d1e'], [1, '#070915']]);
      ctx.fillRect(x, cardTop, w, cardH);
      var rg1 = ctx.createRadialGradient(x + w, cardTop, 0, x + w, cardTop, 700);
      rg1.addColorStop(0, 'rgba(184,255,61,.24)');
      rg1.addColorStop(0.55, 'rgba(184,255,61,0)');
      rg1.addColorStop(1, 'rgba(184,255,61,0)');
      ctx.fillStyle = rg1;
      ctx.fillRect(x, cardTop, w, cardH);
      var rg2 = ctx.createRadialGradient(x, cardBottom, 0, x, cardBottom, 760);
      rg2.addColorStop(0, 'rgba(124,92,255,.36)');
      rg2.addColorStop(0.6, 'rgba(124,92,255,0)');
      rg2.addColorStop(1, 'rgba(124,92,255,0)');
      ctx.fillStyle = rg2;
      ctx.fillRect(x, cardTop, w, cardH);
      ctx.restore();
      strokeRound(ctx, x + 1, cardTop + 1, w - 2, cardH - 2, 44, makeGrad(ctx, x, cardTop, x + w, cardTop + cardH, [[0, 'rgba(184,255,61,.65)'], [0.45, 'rgba(124,92,255,.15)'], [1, 'rgba(124,92,255,.65)']]), 2);

      var yy = cardTop + padTop;
      // top row
      drawBrandMark(ctx, innerX, yy, 30, accent, accent2);
      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '3.1px');
      ctx.fillStyle = 'rgba(247,248,252,.82)';
      ctx.fillText('COPILOT WRAPPED', innerX + 44, yy + 23);
      setTracking(ctx, '0px');
      drawPill(ctx, S.yearLabel, x + w - padX, yy - 2, 46, {
        align: 'right',
        size: 23,
        weight: 800,
        padX: 22,
        grad: [[0, accent], [1, accent2]],
        color: '#070915',
      });
      yy += 46 + 22;
      // name
      setFont(ctx, 900, 72, FONT);
      setTracking(ctx, '-0.035em');
      ctx.fillStyle = '#f7f8fc';
      for (var n = 0; n < nameLines.length; n += 1) ctx.fillText(nameLines[n], innerX, yy + 56 + n * 73.5);
      setTracking(ctx, '0px');
      yy += nameLines.length * 73.5 + 22;
      // sub
      setFont(ctx, 600, 31, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.72)';
      for (var s = 0; s < subLines.length; s += 1) ctx.fillText(subLines[s], innerX, yy + 26 + s * 42);
      yy += subLines.length * 42 + 22 + 4;
      // share grid
      var gridW = innerW;
      var statW = (gridW - 16) / 2;
      var gridTop = yy;
      drawStatCard(ctx, stats[0], innerX, gridTop, statW);
      drawStatCard(ctx, stats[1], innerX + statW + 16, gridTop, statW);
      drawStatCard(ctx, stats[2], innerX, gridTop + row1H + 16, statW);
      drawStatCard(ctx, stats[3], innerX + statW + 16, gridTop + row1H + 16, statW);
      yy = gridTop + row1H + 16 + row2H + 22;
      // persona box
      if (personaH > 0) {
        fillRound(ctx, innerX, yy, innerW, personaH, 26, 'rgba(184,255,61,.09)');
        strokeRound(ctx, innerX + 0.5, yy + 0.5, innerW - 1, personaH - 1, 26, 'rgba(184,255,61,.3)', 1);
        setFont(ctx, 800, 21, FONT);
        setTracking(ctx, '3.36px');
        ctx.fillStyle = accent;
        ctx.fillText('COPILOT PERSONALITY', innerX + 26, yy + 22 + 16);
        setTracking(ctx, '0px');
        setFont(ctx, 800, 33, FONT);
        ctx.fillStyle = '#f7f8fc';
        for (var pt = 0; pt < personaLines.length; pt += 1) ctx.fillText(personaLines[pt], innerX + 26, yy + 22 + 25 + 6 + 27 + pt * 43);
        yy += personaH + 22;
      }
      // synthetic badge
      if (synthH > 0) {
        var sw = innerW;
        setFont(ctx, 800, 24, FONT);
        for (var sl = 0; sl < synthLines.length; sl += 1) sw = Math.max(sw, 0);
        // use natural width up to innerW
        var maxLineW = 0;
        for (var swi = 0; swi < synthLines.length; swi += 1) maxLineW = Math.max(maxLineW, ctx.measureText(synthLines[swi]).width);
        var boxW = Math.min(innerW, maxLineW + 40);
        fillRound(ctx, innerX, yy, boxW, synthH, 18, 'rgba(255,184,77,.15)');
        strokeRound(ctx, innerX + 0.5, yy + 0.5, boxW - 1, synthH - 1, 18, 'rgba(255,184,77,.55)', 1);
        ctx.fillStyle = '#ffe0ae';
        for (var sli = 0; sli < synthLines.length; sli += 1) ctx.fillText(synthLines[sli], innerX + 20, yy + 14 + 24 + sli * 32);
        yy += synthH + 22;
      }
      // foot
      var footTop = cardBottom - 46 - 14 - 31;
      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(innerX, footTop + 0.5);
      ctx.lineTo(innerX + innerW, footTop + 0.5);
      ctx.stroke();
      setFont(ctx, 700, 24, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      ctx.fillText('Made locally · No cloud · No tracking', innerX, footTop + 14 + 24);
      ctx.textAlign = 'right';
      ctx.fillText('Read-only on your logs', innerX + innerW, footTop + 14 + 24);
      ctx.textAlign = 'left';

      setFont(ctx, 500, 26, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.55)';
      drawWrapped(
        ctx,
        'This share card is intentionally project-free: it never contains project names, workspace identities, file paths, prompts or responses. Use Save PNG for this slide or Share to send the image.',
        64,
        cardBottom + 26 + 28,
        952,
        36,
        'left'
      );
    }

    // ---------- origin / growth / journey / focus ----------
    // Shrinks the number until number + unit fit the card width, so large
    // values are never clipped at the right edge of the export.
    function drawBigStat(ctx, o) {
      drawCard(ctx, o.x, o.y, o.w, o.h);
      var padX = 36;
      var innerW = o.w - padX * 2;
      setFont(ctx, 800, 25, FONT);
      setTracking(ctx, '3.75px');
      ctx.fillStyle = o.accent;
      ctx.textAlign = 'left';
      ctx.fillText(String(o.label).toUpperCase(), o.x + padX, o.y + 64);
      setTracking(ctx, '0px');
      var unitW = 0;
      if (o.unit) {
        setFont(ctx, 800, 40, FONT);
        unitW = ctx.measureText(o.unit).width + 14;
      }
      var size = fitFont(ctx, o.number, Math.max(80, innerW - unitW), o.start || 172, 40, 900, FONT);
      var base = o.numBase || o.y + o.h - (o.meta && !o.metaTop ? 84 : 44);
      setFont(ctx, 900, size, FONT);
      setTracking(ctx, '-0.06em');
      ctx.fillStyle = o.accentNum
        ? makeGrad(ctx, o.x + padX, base - size, o.x + padX + 360, base, [[0.06, '#ffffff'], [0.6, o.accent], [1, o.accent2]])
        : '#f7f8fc';
      ctx.fillText(o.number, o.x + padX, base);
      var nw = ctx.measureText(o.number).width;
      setTracking(ctx, '0px');
      if (o.unit) {
        setFont(ctx, 800, 40, FONT);
        ctx.fillStyle = o.accent;
        ctx.fillText(o.unit, o.x + padX + nw + 14, base);
      }
      if (o.meta) {
        var metaY = o.metaTop ? o.y + 110 : o.y + o.h - 30;
        var ms = fitFont(ctx, o.meta, innerW, 27, 21, 600, FONT);
        drawFittedText(ctx, o.meta, o.x + padX, metaY, innerW, 600, ms, 'rgba(247,248,252,.65)');
      }
    }
    function drawBottomNote(ctx, text) {
      var nb = bottomNoteBaseline(ctx, text, 952);
      drawNote(ctx, text, nb.first, 952);
      return nb.prevBottom;
    }
    function drawGradText(ctx, text, x, baseline, maxW, start, min, accent, accent2) {
      var size = fitFont(ctx, text, maxW, start, min, 900, FONT);
      setFont(ctx, 900, size, FONT);
      setTracking(ctx, '-0.04em');
      ctx.fillStyle = makeGrad(ctx, x, baseline - size, x + Math.min(maxW, 700), baseline, [[0.04, '#ffffff'], [0.62, accent], [1, accent2]]);
      ctx.fillText(text, x, baseline);
      setTracking(ctx, '0px');
      return size;
    }
    function drawCardLabel(ctx, text, x, y, accent) {
      setFont(ctx, 800, 24, FONT);
      setTracking(ctx, '4.3px');
      ctx.fillStyle = accent;
      ctx.textAlign = 'left';
      ctx.fillText(String(text).toUpperCase(), x, y);
      setTracking(ctx, '0px');
    }

    function drawOrigin(ctx, S) {
      var o = S.aggregate.origin || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      var top = drawHeader(ctx, pad2(S.stepNo) + ' · Origin story', 'Where it all *began.*', accent, accent2) + 10;
      var heroH = 230;
      drawCard(ctx, 64, top, 952, heroH);
      drawCardLabel(ctx, 'First recorded session', 104, top + 64, accent);
      drawGradText(ctx, fmtDateKey(o.date), 104, top + 180, 872, 110, 48, accent, accent2);
      var y = top + heroH + 26;
      if (finite(o.daysSince)) {
        drawBigStat(ctx, {
          x: 64, y: y, w: 952, h: 330, label: 'Since then', number: fmtInt(o.daysSince),
          unit: int(o.daysSince) === 1 ? 'day' : 'days', accentNum: true, accent: accent, accent2: accent2,
          meta: 'from your first recorded session ' + (o.daysSinceRef === 'lastActive' ? 'to your latest one' : 'to the day this story was made'),
        });
        y += 330 + 26;
      }
      var facts = [];
      if (o.sourceLabel) facts.push(['Where', o.sourceLabel]);
      if (o.projectDisplayName) facts.push([S.privacyPrivate ? 'Project · alias' : 'Project', o.projectDisplayName]);
      if (list(o.models).length) facts.push([list(o.models).length === 1 ? 'Model' : 'Models', list(o.models).join(', ')]);
      if (facts.length) {
        var rowH = 70;
        var cardH = 40 + facts.length * rowH;
        drawCard(ctx, 64, y, 952, cardH);
        for (var i = 0; i < facts.length; i += 1) {
          var base = y + 66 + i * rowH;
          setFont(ctx, 800, 22, FONT);
          setTracking(ctx, '3px');
          ctx.fillStyle = accent;
          ctx.fillText(facts[i][0].toUpperCase(), 104, base);
          setTracking(ctx, '0px');
          var vs = fitFont(ctx, facts[i][1], 872 - 250, 34, 22, 800, FONT);
          drawFittedText(ctx, facts[i][1], 104 + 250, base, 872 - 250, 800, vs, '#f7f8fc');
        }
      }
      drawBottomNote(ctx, 'The earliest dated session in view. Only details your local logs recorded are shown; anything missing is left out, not guessed.');
    }

    function drawGrowth(ctx, S) {
      var g = S.aggregate.growth || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      var top = drawHeader(ctx, pad2(S.stepNo) + ' · Growth', 'From first steps to *full stride.*', accent, accent2) + 10;
      var cardH = 360;
      drawBigStat(ctx, { x: 64, y: top, w: 466, h: cardH, label: 'Then', number: fmtInt(g.firstTurns), unit: 'turns', meta: fmtMonthKey(g.firstMonth) + ' · first active month', metaTop: true, accent: accent, accent2: accent2 });
      drawBigStat(ctx, { x: 550, y: top, w: 466, h: cardH, label: 'Peak', number: fmtInt(g.peakTurns), unit: 'turns', meta: fmtMonthKey(g.peakMonth) + ' · busiest month', metaTop: true, accentNum: true, accent: accent, accent2: accent2 });
      var gy = top + cardH + 26;
      var gh = 380;
      drawCard(ctx, 64, gy, 952, gh);
      drawCardLabel(ctx, 'Growth multiple', 104, gy + 64, accent);
      var mult = fmtMultiple(g.multiple) + '×';
      var size = fitFont(ctx, mult, 872, 220, 60, 900, FONT);
      setFont(ctx, 900, size, FONT);
      setTracking(ctx, '-0.06em');
      ctx.fillStyle = makeGrad(ctx, 104, gy + 90, 104 + 700, gy + 280, [[0.06, '#ffffff'], [0.58, accent], [1, accent2]]);
      ctx.fillText(mult, 104, gy + 270);
      setTracking(ctx, '0px');
      var ms = fitFont(ctx, 'more turns in your peak month than in your first', 872, 34, 22, 700, FONT);
      drawFittedText(ctx, 'more turns in your peak month than in your first', 104, gy + 336, 872, 700, ms, 'rgba(247,248,252,.78)');
      drawBottomNote(ctx, 'Compares your first active month with your busiest one across ' + fmtInt(g.activeMonths) + ' active months on record. Months with no turns are not counted.');
    }

    function dayNo(key) {
      var p = parseDateKey(key);
      return p ? Math.floor(Date.UTC(p.y, p.m - 1, p.d) / 86400000) : 0;
    }
    function drawJourney(ctx, S) {
      var mj = S.aggregate.modelJourney || {};
      var models = list(mj.models);
      var accent = S.accent;
      var accent2 = S.accent2;
      var top = drawHeader(ctx, pad2(S.stepNo) + ' · Model journey', 'Your *model journey.*', accent, accent2) + 10;
      var noteText = 'Based only on sessions where local logs recorded a model name. Dates use each session\'s start and end.';
      var noteTop = bottomNoteBaseline(ctx, noteText, 952).prevBottom;
      var rowH = 100;
      var cardH = 92 + models.length * rowH;
      drawCard(ctx, 64, top, 952, cardH);
      setFont(ctx, 800, 29, FONT);
      ctx.fillStyle = '#f7f8fc';
      ctx.fillText('First seen → last seen', 100, top + 62);
      var more = int(mj.totalModels) > models.length ? ' · top ' + models.length + ' of ' + fmtInt(mj.totalModels) + ' by turns' : '';
      setFont(ctx, 600, 23, FONT);
      ctx.fillStyle = 'rgba(247,248,252,.5)';
      ctx.textAlign = 'right';
      ctx.fillText('by first use' + more, 980, top + 62);
      ctx.textAlign = 'left';
      var min = Infinity;
      var max = -Infinity;
      for (var k = 0; k < models.length; k += 1) {
        min = Math.min(min, dayNo(models[k].firstSeen));
        max = Math.max(max, dayNo(models[k].lastSeen));
      }
      var span = max - min;
      var grad = makeGrad(ctx, 100, 0, 980, 0, [[0, accent], [1, accent2]]);
      for (var i = 0; i < models.length; i += 1) {
        var m = models[i];
        var ry = top + 92 + i * rowH;
        var val = fmtInt(m.turns);
        setFont(ctx, 600, 22, FONT);
        var uw = ctx.measureText(' turns').width;
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(247,248,252,.52)';
        ctx.fillText(' turns', 980, ry + 30);
        setFont(ctx, 800, 28, FONT);
        var vw = ctx.measureText(val).width;
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText(val, 980 - uw, ry + 30);
        ctx.textAlign = 'left';
        drawFittedText(ctx, m.name, 100, ry + 30, 880 - vw - uw - 24, 700, 28, 'rgba(247,248,252,.9)');
        var left = span > 0 ? (dayNo(m.firstSeen) - min) / span : 0;
        var width = span > 0 ? Math.max(0.02, (dayNo(m.lastSeen) - dayNo(m.firstSeen)) / span) : 1;
        left = Math.min(0.98, left);
        width = Math.min(1 - left, width);
        fillRound(ctx, 100, ry + 46, 880, 14, 7, 'rgba(255,255,255,.09)');
        fillRound(ctx, 100 + 880 * left, ry + 46, Math.max(14, 880 * width), 14, 7, grad);
        setFont(ctx, 600, 22, FONT);
        ctx.fillStyle = 'rgba(247,248,252,.52)';
        ctx.fillText(m.firstSeen === m.lastSeen ? fmtDateKey(m.firstSeen) : fmtDateRange(m.firstSeen, m.lastSeen), 100, ry + 88);
      }
      // Quarter leaders: keep the most recent rows that fit above the note.
      var quarters = list(mj.quarters).slice(-6);
      var qy = top + cardH + 26;
      var cellH = 96;
      var gap = 12;
      var avail = noteTop - 24 - qy;
      var maxRows = Math.floor((avail - 72 + gap) / (cellH + gap));
      if (maxRows > 0 && quarters.length) {
        var rows = Math.min(maxRows, Math.ceil(quarters.length / 2));
        quarters = quarters.slice(-rows * 2);
        rows = Math.ceil(quarters.length / 2);
        var qh = 72 + rows * cellH + (rows - 1) * gap + 28;
        drawCard(ctx, 64, qy, 952, qh);
        setFont(ctx, 800, 29, FONT);
        ctx.fillStyle = '#f7f8fc';
        ctx.fillText('Leading model by quarter', 100, qy + 58);
        var cw = (880 - 14) / 2;
        for (var q = 0; q < quarters.length; q += 1) {
          var cx = 100 + (q % 2) * (cw + 14);
          var cy = qy + 80 + Math.floor(q / 2) * (cellH + gap);
          fillRound(ctx, cx, cy, cw, cellH, 22, 'rgba(255,255,255,.05)');
          strokeRound(ctx, cx + 0.5, cy + 0.5, cw - 1, cellH - 1, 22, 'rgba(255,255,255,.1)', 1);
          setFont(ctx, 800, 20, FONT);
          setTracking(ctx, '2.5px');
          ctx.fillStyle = accent;
          ctx.fillText(fmtQuarterKey(quarters[q].quarter).toUpperCase(), cx + 20, cy + 30);
          setTracking(ctx, '0px');
          drawFittedText(ctx, quarters[q].model || '—', cx + 20, cy + 62, cw - 40, 800, 26, '#f7f8fc');
          if (finite(quarters[q].share)) {
            setFont(ctx, 600, 19, FONT);
            ctx.fillStyle = 'rgba(247,248,252,.5)';
            ctx.fillText(Math.round(quarters[q].share * 100) + '% of attributed turns', cx + 20, cy + 86);
          }
        }
      }
      drawBottomNote(ctx, noteText);
    }

    function drawFocus(ctx, S) {
      var f = S.aggregate.focus || {};
      var style = FOCUS_STYLES[f.style] || FOCUS_STYLES.balanced;
      var busy = f.mostSwitchedDay || {};
      var accent = S.accent;
      var accent2 = S.accent2;
      var top = drawHeader(ctx, pad2(S.stepNo) + ' · Focus', 'Deep focus or *juggling act?*', accent, accent2) + 10;
      var heroH = 250;
      drawCard(ctx, 64, top, 952, heroH);
      drawCardLabel(ctx, 'Your style', 104, top + 64, accent);
      drawGradText(ctx, style.title, 104, top + 160, 872, 92, 48, accent, accent2);
      var bs = fitFont(ctx, style.blurb, 872, 32, 22, 700, FONT);
      drawFittedText(ctx, style.blurb, 104, top + 214, 872, 700, bs, 'rgba(247,248,252,.78)');
      var y = top + heroH + 26;
      drawBigStat(ctx, {
        x: 64, y: y, w: 466, h: 330, label: 'Projects / day', number: fmtRatio(f.avgProjectsPerDay), unit: 'avg', accentNum: true,
        meta: fmtInt(f.distinctProjects) + (int(f.distinctProjects) === 1 ? ' project' : ' projects') + ' · ' + fmtInt(f.activeDays) + ' days',
        accent: accent, accent2: accent2,
      });
      drawBigStat(ctx, {
        x: 550, y: y, w: 466, h: 330, label: 'Single-project', number: fmtInt(f.singleProjectShare) + '%',
        meta: fmtInt(f.singleProjectDays) + ' of ' + fmtInt(f.activeDays) + ' days on one project', accent: accent, accent2: accent2,
      });
      y += 330 + 26;
      drawBigStat(ctx, {
        x: 64, y: y, w: 952, h: 300, label: 'Most context-switched day', number: fmtInt(busy.projects),
        unit: int(busy.projects) === 1 ? 'project' : 'projects', meta: fmtDateKey(busy.date), start: 150, accent: accent, accent2: accent2,
      });
      drawBottomNote(ctx, 'Distinct attributed projects per day, by session start. Folderless and unattributed chats are left out of switching counts.');
    }

    var SLIDE_STYLE = {
      intro: { accent: '#b8ff3d', accent2: '#7c5cff' },
      volume: { accent: '#5cf2d6', accent2: '#4f7dff' },
      activity: { accent: '#b8ff3d', accent2: '#22c9a5' },
      records: { accent: '#ffb84d', accent2: '#ff5d7a' },
      models: { accent: '#9d8cff', accent2: '#5ad8ff' },
      projects: { accent: '#ff7ac6', accent2: '#8f6bff' },
      tools: { accent: '#5ad8ff', accent2: '#b8ff3d' },
      peak: { accent: '#ffd55c', accent2: '#ff8a5c' },
      tokens: { accent: '#7cf2b0', accent2: '#4f9dff' },
      origin: { accent: '#7cc4ff', accent2: '#b48cff' },
      growth: { accent: '#5cf2d6', accent2: '#b8ff3d' },
      journey: { accent: '#5ad8ff', accent2: '#ff7ac6' },
      focus: { accent: '#ff7ac6', accent2: '#ffb84d' },
      personality: { accent: '#ff9f6b', accent2: '#c17cff' },
      summary: { accent: '#b8ff3d', accent2: '#7c5cff' },
    };
    function stateFor(slideEl) {
      var a = data || {};
      var id = slideEl ? slideEl.dataset.slide : 'intro';
      var fallback = SLIDE_STYLE[id] || SLIDE_STYLE.intro;
      return {
        aggregate: a,
        totals: a.totals || { sessions: 0, turns: 0, userTurns: 0, assistantTurns: 0, sources: {} },
        activity: a.activity || {},
        coverage: a.coverage || {},
        tokenSlide: a.tokenSlide || { supported: false, fields: [], costSupported: false },
        cost: a.cost || null,
        usage: a.usage || {},
        metricAvailability: a.metricAvailability || {},
        personality: a.personality || { title: '', blurb: '', traits: [], labels: {} },
        yearLabel: a.yearLabel || 'All time',
        synthetic: !!a.synthetic,
        privacyPrivate: !!a.privacyPrivate,
        accent: (slideEl && slideEl.dataset.accent) || fallback.accent,
        accent2: (slideEl && slideEl.dataset.accent2) || fallback.accent2,
      };
    }
    function drawSlide(ctx, id, S) {
      if (id === 'intro') return drawIntro(ctx, S);
      if (id === 'volume') return drawVolume(ctx, S);
      if (id === 'activity') return drawActivity(ctx, S);
      if (id === 'records') return drawRecords(ctx, S);
      if (id === 'models') return drawLineup(ctx, S, 'models');
      if (id === 'projects') return drawLineup(ctx, S, 'projects');
      if (id === 'tools') return drawTools(ctx, S);
      if (id === 'peak') return drawPeak(ctx, S);
      if (id === 'tokens') return drawTokens(ctx, S);
      if (id === 'origin') return drawOrigin(ctx, S);
      if (id === 'growth') return drawGrowth(ctx, S);
      if (id === 'journey') return drawJourney(ctx, S);
      if (id === 'focus') return drawFocus(ctx, S);
      if (id === 'personality') return drawPersonalityFull(ctx, S);
      if (id === 'summary') return drawSummary(ctx, S);
    }
    function renderSlideToCanvas(index) {
      var idx = typeof index === 'number' && Number.isFinite(index) ? Math.floor(index) : current;
      idx = clamp(idx, 0, Math.max(0, total - 1));
      var el = slides[idx] || slides[0] || null;
      var S = stateFor(el);
      S.stepNo = idx;
      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      drawBackground(ctx, S.accent, S.accent2);
      drawSlide(ctx, el ? el.dataset.slide : 'intro', S);
      drawChrome(ctx, S, idx, total || 1);
      return canvas;
    }

    // ---------- DOM playback ----------
    function pad2Safe(n) {
      return n < 10 ? '0' + n : String(n);
    }
    function announce(text) {
      if (statusEl) statusEl.textContent = text;
    }
    function setNote(text) {
      if (!exportNote) return;
      exportNote.textContent = text || '';
      if (noteTimer) {
        clearTimeout(noteTimer);
        noteTimer = 0;
      }
    }
    function slideLabel(i) {
      var el = slides[i];
      if (!el) return '';
      var aria = el.getAttribute('aria-label') || '';
      return aria.replace(/\s+slide$/i, '');
    }
    function updateURL() {
      try {
        var nextParams = new URLSearchParams(window.location.search || '');
        nextParams.set('slide', String(current + 1));
        if (forcedStill) nextParams.set('still', '1');
        var q = nextParams.toString();
        var next = window.location.pathname + (q ? '?' + q : '') + (window.location.hash || '');
        window.history.replaceState(null, '', next);
      } catch (e) {}
    }
    function fit() {
      var rect = stage.getBoundingClientRect();
      var vw = rect.width || window.innerWidth || W;
      var vh = rect.height || window.innerHeight || H;
      if (vw <= 0 || vh <= 0) return;
      var scale = Math.min(vw / W, vh / H);
      deck.style.setProperty('--scale', String(scale));
      var framed = vw > 600 && vw / vh > 9 / 16;
      if (framed) deck.classList.add('framed');
      else deck.classList.remove('framed');
    }
    // Shrink data-fit stat numbers until they fit inside their card, mirroring
    // the canvas renderer's fitFont for the on-screen DOM path. Layout metrics
    // are unaffected by the deck's transform scale, so this is scale-safe.
    function fitDomNumbers() {
      var els = deck.querySelectorAll('[data-fit]');
      var scale = 1;
      var tr = window.getComputedStyle(deck).transform;
      if (tr && tr !== 'none') {
        try {
          scale = new DOMMatrix(tr).a || 1;
        } catch (e) {
          scale = 1;
        }
      }
      for (var i = 0; i < els.length; i += 1) {
        var el = els[i];
        var host = el.parentElement;
        if (!host) continue;
        el.style.fontSize = '';
        var size = parseFloat(window.getComputedStyle(el).fontSize) || 0;
        if (!(size > 0)) continue;
        var guard = 0;
        while (guard < 120 && size > 44) {
          var over = host.scrollWidth > host.clientWidth + 1;
          if (!over) {
            var range = document.createRange();
            range.selectNodeContents(el);
            var rects = range.getClientRects();
            var w = 0;
            for (var r = 0; r < rects.length; r += 1) w = Math.max(w, rects[r].width);
            var hostCS = window.getComputedStyle(host);
            var avail = host.clientWidth - (parseFloat(hostCS.paddingLeft) || 0) - (parseFloat(hostCS.paddingRight) || 0);
            over = w / scale > avail + 1;
          }
          if (!over) break;
          size = Math.max(44, size - Math.max(2, Math.round(size * 0.05)));
          el.style.fontSize = size + 'px';
          guard += 1;
        }
      }
    }
    function setProgress(p) {
      var frac = clamp(p, 0, 1);
      for (var i = 0; i < segs.length; i += 1) {
        var fill = segs[i].querySelector('.fill');
        if (!fill) continue;
        var width = i < current ? 100 : i === current ? frac * 100 : 0;
        fill.style.width = width.toFixed(2) + '%';
      }
    }
    function applySlideDom() {
      for (var i = 0; i < slides.length; i += 1) {
        var el = slides[i];
        var active = i === current;
        if (active) {
          el.classList.add('active');
          el.setAttribute('aria-hidden', 'false');
          el.removeAttribute('inert');
        } else {
          el.classList.remove('active');
          el.setAttribute('aria-hidden', 'true');
          el.setAttribute('inert', '');
        }
      }
      for (var s = 0; s < segs.length; s += 1) {
        segs[s].classList.toggle('done', s < current);
        segs[s].classList.toggle('current', s === current);
        if (s === current) segs[s].setAttribute('aria-current', 'step');
        else segs[s].removeAttribute('aria-current');
      }
      var elNow = slides[current];
      if (elNow) {
        var accent = elNow.dataset.accent || '#b8ff3d';
        var accent2 = elNow.dataset.accent2 || '#7c5cff';
        stage.style.setProperty('--accent', accent);
        stage.style.setProperty('--accent2', accent2);
      }
    }
    function syncChrome() {
      if (prevBtn) prevBtn.disabled = current === 0;
      if (nextBtn) nextBtn.disabled = current === total - 1;
      if (pauseBtn) {
        var st = playing ? 'playing' : current === total - 1 && elapsed >= SLIDE_MS ? 'replay' : 'paused';
        pauseBtn.dataset.state = st;
        var label = st === 'playing' ? 'Pause story (P)' : st === 'replay' ? 'Replay story (P)' : 'Play story (P)';
        pauseBtn.setAttribute('aria-label', label);
        pauseBtn.title = label;
      }
    }
    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    }
    function tick(ts) {
      if (!playing) return;
      if (!lastTs) lastTs = ts;
      var dt = Math.min(250, Math.max(0, ts - lastTs));
      lastTs = ts;
      elapsed = Math.min(SLIDE_MS, elapsed + dt);
      setProgress(elapsed / SLIDE_MS);
      if (elapsed >= SLIDE_MS) {
        if (current < total - 1) {
          showSlide(current + 1);
          return;
        }
        finish();
        return;
      }
      rafId = requestAnimationFrame(tick);
    }
    function finish() {
      playing = false;
      stopLoop();
      elapsed = SLIDE_MS;
      setProgress(1);
      syncChrome();
      announce('End of story. Slide ' + (current + 1) + ' of ' + total + '.');
    }
    function showSlide(i) {
      if (!total) return;
      i = clamp(Math.floor(Number(i) || 0), 0, total - 1);
      current = i;
      elapsed = 0;
      lastTs = 0;
      applySlideDom();
      setProgress(0);
      updateURL();
      announce('Slide ' + (current + 1) + ' of ' + total + ': ' + slideLabel(current));
      if (playing) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
      syncChrome();
    }
    function play() {
      if (playing) return;
      if (current === total - 1 && elapsed >= SLIDE_MS) {
        playing = true;
        showSlide(0);
        syncChrome();
        return;
      }
      playing = true;
      lastTs = 0;
      syncChrome();
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(tick);
    }
    function pause() {
      if (!playing) return;
      playing = false;
      stopLoop();
      syncChrome();
    }
    function togglePlay() {
      if (playing) pause();
      else play();
    }
    function nextSlide() {
      if (current < total - 1) showSlide(current + 1);
    }
    function prevSlide() {
      if (current > 0) showSlide(current - 1);
    }

    // ---------- export / share ----------
    function dataUrlToBlob(dataUrl) {
      var parts = dataUrl.split(',');
      var mime = /:(.*?);/.exec(parts[0]);
      var binary = atob(parts[1]);
      var len = binary.length;
      var bytes = new Uint8Array(len);
      for (var i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime ? mime[1] : 'image/png' });
    }
    function canvasToBlob(canvas) {
      return new Promise(function (resolve, reject) {
        var done = false;
        function finishBlob(blob) {
          if (done) return;
          if (blob) {
            done = true;
            resolve(blob);
          }
        }
        try {
          if (canvas.toBlob) {
            canvas.toBlob(function (blob) {
              if (blob) finishBlob(blob);
              else {
                try {
                  finishBlob(dataUrlToBlob(canvas.toDataURL('image/png')));
                } catch (e) {
                  reject(e);
                }
              }
            }, 'image/png');
          } else {
            finishBlob(dataUrlToBlob(canvas.toDataURL('image/png')));
          }
        } catch (e) {
          reject(e);
        }
      });
    }
    function slugForData() {
      var slug = String((data && data.yearLabel) || 'all-time')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'all-time';
      if (data && data.synthetic) slug += '-demo';
      if (data && data.privacyPrivate) slug += '-private';
      return slug;
    }
    function filenameFor(index) {
      return 'copilot-wrapped-' + slugForData() + '-slide-' + padTwo(index + 1) + '.png';
    }
    function padTwo(n) {
      return n < 10 ? '0' + n : String(n);
    }
    function exportSlideBlob(index) {
      return Promise.resolve().then(function () {
        var idx = index === undefined || index === null ? current : index;
        var canvas = renderSlideToCanvas(idx);
        return canvasToBlob(canvas);
      });
    }
    function downloadBlob(blob, name) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try {
          if (a.parentNode) a.parentNode.removeChild(a);
        } catch (e) {}
        try {
          URL.revokeObjectURL(url);
        } catch (e) {}
      }, 1200);
    }
    function downloadCurrent() {
      if (exporting) return Promise.resolve();
      exporting = true;
      var idx = current;
      setNote('Preparing slide ' + (idx + 1) + '…');
      return exportSlideBlob(idx).then(
        function (blob) {
          try {
            downloadBlob(blob, filenameFor(idx));
            setNote('Saved slide ' + (idx + 1) + ' as PNG.');
            announce('Saved slide ' + (idx + 1) + ' as PNG.');
          } catch (e) {
            setNote('Could not save PNG in this browser.');
          }
          exporting = false;
        },
        function () {
          setNote('Could not save PNG in this browser.');
          exporting = false;
        }
      );
    }
    function delay(ms) {
      return new Promise(function (resolve) {
        setTimeout(resolve, ms);
      });
    }
    function setExportButtonsDisabled(disabled) {
      if (saveBtn) saveBtn.disabled = disabled;
      if (allBtn) allBtn.disabled = disabled;
      if (shareBtn) shareBtn.disabled = disabled;
    }
    function downloadAll() {
      if (exporting) return Promise.resolve();
      exporting = true;
      setExportButtonsDisabled(true);
      var count = total;
      setNote('Exporting slide 1 of ' + count + '…');
      var chain = Promise.resolve();
      for (var i = 0; i < count; i += 1) {
        (function (idx) {
          chain = chain.then(function () {
            if (idx > 0) setNote('Exporting slide ' + (idx + 1) + ' of ' + count + '…');
            return exportSlideBlob(idx).then(function (blob) {
              downloadBlob(blob, filenameFor(idx));
              return delay(180);
            });
          });
        })(i);
      }
      return chain
        .then(function () {
          setNote('Saved ' + count + ' slides as PNG.');
          announce('Saved ' + count + ' slides as PNG.');
        })
        .catch(function () {
          setNote('Could not save all slides in this browser.');
        })
        .then(function () {
          exporting = false;
          setExportButtonsDisabled(false);
          syncChrome();
        });
    }
    function fallbackShareDownload(blob, idx) {
      try {
        downloadBlob(blob, filenameFor(idx));
        setNote('Sharing unavailable — slide downloaded instead.');
        announce('Sharing unavailable — slide downloaded instead.');
      } catch (e) {
        setNote('Could not share slide in this browser.');
      }
    }
    function shareCurrent() {
      if (exporting) return Promise.resolve();
      exporting = true;
      var idx = current;
      return exportSlideBlob(idx)
        .then(function (blob) {
          var file = null;
          try {
            file = new File([blob], filenameFor(idx), { type: 'image/png' });
          } catch (e) {
            file = null;
          }
          var canShare = false;
          try {
            canShare = !!(navigator.share && file && (!navigator.canShare || navigator.canShare({ files: [file] })));
          } catch (e) {
            canShare = false;
          }
          if (!canShare) {
            exporting = false;
            fallbackShareDownload(blob, idx);
            return undefined;
          }
          try {
            return Promise.resolve(
              navigator.share({ files: [file], title: 'Copilot Wrapped', text: 'My local Copilot Wrapped story' })
            ).then(
              function () {
                exporting = false;
                setNote('Shared slide ' + (idx + 1) + '.');
              },
              function (err) {
                exporting = false;
                if (err && err.name === 'AbortError') return;
                fallbackShareDownload(blob, idx);
              }
            );
          } catch (e) {
            exporting = false;
            fallbackShareDownload(blob, idx);
            return undefined;
          }
        })
        .catch(function () {
          exporting = false;
          setNote('Could not share slide in this browser.');
        });
    }

    // ---------- events ----------
    function onSegmentClick(ev) {
      ev.stopPropagation();
      var raw = this.getAttribute('data-goto');
      showSlide(Number(raw));
    }
    for (var si = 0; si < segs.length; si += 1) segs[si].addEventListener('click', onSegmentClick);
    if (prevBtn) {
      prevBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        prevSlide();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        nextSlide();
      });
    }
    if (pauseBtn) {
      pauseBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        togglePlay();
      });
    }
    if (saveBtn) {
      saveBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        downloadCurrent();
      });
    }
    if (allBtn) {
      allBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        downloadAll();
      });
    }
    if (shareBtn) {
      shareBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        shareCurrent();
      });
    }
    viewport.addEventListener('click', function (ev) {
      if (moving || exporting) return;
      var t = ev.target;
      if (t && t.closest && t.closest('button,a,input,textarea,select')) return;
      var rect = viewport.getBoundingClientRect();
      if (!rect.width) return;
      var rel = (ev.clientX - rect.left) / rect.width;
      if (rel < 0.32) prevSlide();
      else nextSlide();
    });
    viewport.addEventListener('pointerdown', function (ev) {
      if (exporting) return;
      var t = ev.target;
      if (t && t.closest && t.closest('button,a,input,textarea,select')) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      pointerStart = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    });
    viewport.addEventListener('pointerup', function (ev) {
      if (!pointerStart || pointerStart.id !== ev.pointerId) return;
      var dx = ev.clientX - pointerStart.x;
      var dy = ev.clientY - pointerStart.y;
      pointerStart = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        moving = true;
        if (dx < 0) nextSlide();
        else prevSlide();
        if (moveTimer) clearTimeout(moveTimer);
        moveTimer = setTimeout(function () {
          moving = false;
          moveTimer = 0;
        }, 90);
      }
    });
    viewport.addEventListener('pointercancel', function () {
      pointerStart = null;
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      var t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      var key = ev.key;
      if (key === 'ArrowRight' || key === 'PageDown') {
        ev.preventDefault();
        nextSlide();
      } else if (key === 'ArrowLeft' || key === 'PageUp') {
        ev.preventDefault();
        prevSlide();
      } else if (key === 'Home') {
        ev.preventDefault();
        showSlide(0);
      } else if (key === 'End') {
        ev.preventDefault();
        showSlide(total - 1);
      } else if (key === ' ' || key === 'Spacebar' || key === 'Space') {
        if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;
        ev.preventDefault();
        togglePlay();
      } else if (key === 'p' || key === 'P') {
        ev.preventDefault();
        togglePlay();
      } else if (key === 's' || key === 'S') {
        ev.preventDefault();
        shareCurrent();
      }
    });

    function applyMotionPreference() {
      still = forcedStill || !!(motionQuery && motionQuery.matches);
      if (still) deck.classList.add('still');
      else deck.classList.remove('still');
      if (still && playing) {
        playing = false;
        stopLoop();
        syncChrome();
      }
    }
    if (motionQuery) {
      if (motionQuery.addEventListener) motionQuery.addEventListener('change', applyMotionPreference);
      else if (motionQuery.addListener) motionQuery.addListener(applyMotionPreference);
    }
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    if (window.visualViewport && window.visualViewport.addEventListener) window.visualViewport.addEventListener('resize', fit);

    // ---------- boot ----------
    var initial = 0;
    if (params.has('slide')) {
      var n = Number(params.get('slide'));
      if (Number.isFinite(n)) initial = clamp(Math.floor(n) - 1, 0, Math.max(0, total - 1));
    }
    if (still) deck.classList.add('still');
    fit();
    fitDomNumbers();
    playing = false;
    showSlide(initial);
    if (!still) {
      playing = true;
      syncChrome();
      if (rafId) cancelAnimationFrame(rafId);
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    } else {
      playing = false;
      syncChrome();
    }

    window.__wrapped = {
      data: data,
      get index() {
        return current;
      },
      get playing() {
        return playing;
      },
      get total() {
        return total;
      },
      slides: slides.map(function (s) {
        return s.dataset.slide;
      }),
      duration: SLIDE_MS,
      goTo: function (i) {
        showSlide(i);
      },
      next: nextSlide,
      prev: prevSlide,
      play: play,
      pause: pause,
      togglePlay: togglePlay,
      renderSlideToCanvas: renderSlideToCanvas,
      exportSlideBlob: exportSlideBlob,
      shareCurrent: shareCurrent,
      downloadCurrent: downloadCurrent,
      downloadAll: downloadAll,
      fit: fit,
      fitDomNumbers: fitDomNumbers,
      get exporting() {
        return exporting;
      },
    };
    document.documentElement.dataset.storyReady = 'true';
    deck.dataset.ready = 'true';
    window.__wrappedReady = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
