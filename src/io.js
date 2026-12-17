import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_MAX_LINE_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_SNAPSHOT_BYTES = 128 * 1024 * 1024;

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function decodeLine(buffer, first) {
  let start = 0;
  let end = buffer.length;
  if (end > start && buffer[end - 1] === 0x0d) end -= 1;
  if (first && end - start >= 3 && buffer[start] === 0xef && buffer[start + 1] === 0xbb && buffer[start + 2] === 0xbf) {
    start += 3;
  }
  return buffer.subarray(start, end).toString('utf8');
}

/**
 * Stream a UTF-8 line file without ever loading an unbounded line into memory.
 * Oversized lines are discarded as bytes and reported, never decoded.
 */
export async function forEachLine(filePath, options = {}) {
  const maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  const onLine = options.onLine ?? (() => {});
  let pending = Buffer.alloc(0);
  let skipping = false;
  let first = true;
  let lineCount = 0;
  let oversizedLines = 0;
  let bytesRead = 0;
  let lastLineTruncated = false;
  let endedWithNewline = false;

  const emit = async (lineBuffer) => {
    lineCount += 1;
    if (skipping) {
      skipping = false;
      return;
    }
    if (lineBuffer.length > maxLineBytes) {
      oversizedLines += 1;
      return;
    }
    const text = decodeLine(lineBuffer, first);
    first = false;
    await onLine(text, lineCount);
  };

  const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
  try {
    for await (const chunk of stream) {
      bytesRead += chunk.length;
      if (chunk.length > 0) endedWithNewline = chunk[chunk.length - 1] === 0x0a;
      let buf = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      for (;;) {
        const nl = buf.indexOf(0x0a);
        if (nl === -1) break;
        await emit(buf.subarray(0, nl));
        buf = buf.subarray(nl + 1);
      }
      if (buf.length > maxLineBytes) {
        if (!skipping) {
          skipping = true;
          oversizedLines += 1;
        }
        pending = Buffer.alloc(0);
      } else {
        pending = buf;
      }
    }
    if (pending.length > 0 && !skipping) {
      await emit(pending);
    } else if (skipping) {
      // The oversized final line was already counted when it crossed the limit.
    }
  } catch (error) {
    lastLineTruncated = error?.code === 'ERR_STREAM_PREMATURE_CLOSE';
    if (!options.ignoreStreamErrors) throw error;
  } finally {
    stream.destroy();
  }
  return { lineCount, oversizedLines, bytesRead, lastLineTruncated, endedWithNewline };
}

export function readJsonFileLimited(filePath, maxBytes = MAX_JSON_SNAPSHOT_BYTES) {
  const stat = fs.statSync(filePath);
  if (stat.size > maxBytes) {
    const error = new Error(`JSON snapshot exceeds ${maxBytes} bytes`);
    error.code = 'E_OVERSIZED_FILE';
    throw error;
  }
  return fs.readFileSync(filePath, 'utf8');
}

export function canonicalPath(p) {
  const resolved = path.resolve(p);
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(resolved) : fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function rootKeyFor(p, platform = process.platform) {
  const c = canonicalPath(p);
  return platform === 'win32' || platform === 'darwin' ? c.toLowerCase() : c;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function atomicWriteFile(filePath, data) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmp = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, filePath);
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw error;
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
