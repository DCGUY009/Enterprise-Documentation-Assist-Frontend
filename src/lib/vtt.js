/** Minimal WebVTT parser + transcript helpers. */

function parseTimestamp(ts) {
  // 00:01:02.500 or 01:02.500
  const parts = ts.trim().split(':')
  let h = 0, m = 0, s = 0
  if (parts.length === 3) {
    h = parseInt(parts[0], 10)
    m = parseInt(parts[1], 10)
    s = parseFloat(parts[2])
  } else if (parts.length === 2) {
    m = parseInt(parts[0], 10)
    s = parseFloat(parts[1])
  } else return NaN
  return h * 3600 + m * 60 + s
}

/** Returns [{ start, end, text }] sorted by start. */
export function parseVtt(raw) {
  const cues = []
  const blocks = raw.replace(/\r/g, '').split(/\n\n+/)
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    if (!lines.length) continue
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx === -1) continue
    const [a, b] = lines[timeIdx].split('-->')
    const start = parseTimestamp(a)
    const end = parseTimestamp((b || '').split(' ')[1] || b)
    if (!Number.isFinite(start)) continue
    const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (text) cues.push({ start, end: Number.isFinite(end) ? end : start + 2, text })
  }
  cues.sort((x, y) => x.start - y.start)
  return cues
}

/**
 * Merge micro-cues into readable utterances (~sentence chunks).
 * Returns [{ start, end, text }].
 */
export function mergeCues(cues, maxGap = 1.2, maxLen = 220) {
  const out = []
  for (const c of cues) {
    const last = out[out.length - 1]
    if (last && c.start - last.end <= maxGap && last.text.length + c.text.length < maxLen) {
      last.end = c.end
      last.text = `${last.text} ${c.text}`.replace(/\s+/g, ' ')
    } else {
      out.push({ ...c })
    }
  }
  return out
}

/** Utterances overlapping [t - before, t + after], with the "hot" one flagged. */
export function excerptAround(merged, t, before = 18, after = 22, maxLines = 5) {
  const win = merged.filter((c) => c.end >= t - before && c.start <= t + after)
  let lines = win
  if (win.length > maxLines) {
    // keep those closest to t
    lines = [...win]
      .sort((a, b) => Math.abs((a.start + a.end) / 2 - t) - Math.abs((b.start + b.end) / 2 - t))
      .slice(0, maxLines)
      .sort((a, b) => a.start - b.start)
  }
  return lines.map((c) => ({ ...c, hot: t >= c.start - 1.5 && t <= c.end + 1.5 }))
}

/** Plain text of everything said in [from, to] — used to ground mock "AI writing". */
export function textBetween(merged, from, to) {
  return merged
    .filter((c) => c.start >= from && c.start <= to)
    .map((c) => c.text)
    .join(' ')
}
