let _uid = 100
export const uid = (p = 'id') => `${p}_${++_uid}_${Math.random().toString(36).slice(2, 7)}`

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

/** 754 -> "12:34", 3820 -> "1:03:40" */
export function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '0:00'
  sec = Math.max(0, Math.floor(sec))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`
}

export function fmtDuration(sec) {
  if (!Number.isFinite(sec)) return '—'
  const m = Math.round(sec / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export function fmtBytes(b) {
  if (!Number.isFinite(b)) return '—'
  if (b > 1e9) return `${(b / 1e9).toFixed(2)} GB`
  if (b > 1e6) return `${(b / 1e6).toFixed(1)} MB`
  return `${Math.round(b / 1e3)} KB`
}

export function fmtDate(d) {
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function relTime(d) {
  const diff = Date.now() - new Date(d).getTime()
  const min = Math.round(diff / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h}h ago`
  const days = Math.round(h / 24)
  if (days < 30) return `${days}d ago`
  return fmtDate(d)
}

export const initials = (name) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')

const AVATAR_COLORS = ['#4f46e5', '#0b6dcb', '#0d9488', '#b45309', '#be185d', '#7c3aed']
export const avatarColor = (name) => {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

export const countWords = (text) => (text ? text.trim().split(/\s+/).filter(Boolean).length : 0)
