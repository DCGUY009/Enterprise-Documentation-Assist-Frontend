import React, { createContext, useCallback, useContext, useState } from 'react'
import { CheckCircle2, Info, AlertTriangle, Loader2, X } from 'lucide-react'
import { initials, avatarColor, uid } from '../lib/utils.js'

/* ---------- buttons ---------- */
export function Button({ variant = 'secondary', size, icon: Icon, children, className = '', ...rest }) {
  const cls = ['btn', `btn-${variant}`, size ? `btn-${size}` : '', className].filter(Boolean).join(' ')
  return (
    <button className={cls} {...rest}>
      {Icon && <Icon size={size === 'sm' || size === 'xs' ? 14 : 16} strokeWidth={2.1} />}
      {children}
    </button>
  )
}

export function IconButton({ icon: Icon, size = 17, className = '', ...rest }) {
  return (
    <button className={`icon-btn ${className}`} {...rest}>
      <Icon size={size} strokeWidth={2} />
    </button>
  )
}

/* ---------- badge ---------- */
export function Badge({ tone = 'gray', dot, pulse, children, className = '' }) {
  return (
    <span className={`badge badge-${tone} ${pulse ? 'badge-pulse' : ''} ${className}`}>
      {dot && <span className="dot" />}
      {children}
    </span>
  )
}

/* ---------- progress ---------- */
export function Progress({ value, tone = '', style }) {
  return (
    <div className={`progress ${tone}`} style={style}>
      <div style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export const Spinner = ({ size = 16, className = '' }) => (
  <Loader2 size={size} className={`spinner ${className}`} strokeWidth={2.2} />
)

/* ---------- avatar ---------- */
export function Avatar({ name, size = 30 }) {
  return (
    <span
      className="avatar"
      style={{ background: avatarColor(name), width: size, height: size, flexBasis: size, fontSize: size * 0.38 }}
      title={name}
    >
      {initials(name)}
    </span>
  )
}

/* ---------- modal ---------- */
export function Modal({ title, sub, icon, onClose, children, footer, width = 560 }) {
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: width }}>
        <div className="modal-head">
          {icon}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="modal-title">{title}</div>
            {sub && <div className="modal-sub">{sub}</div>}
          </div>
          {onClose && <IconButton icon={X} onClick={onClose} aria-label="Close" />}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

/* ---------- toasts ---------- */
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const push = useCallback((text, type = 'info') => {
    const id = uid('t')
    setToasts((ts) => [...ts, { id, text, type }])
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 4200)
  }, [])
  const icons = { success: CheckCircle2, info: Info, warn: AlertTriangle }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-host">
        {toasts.map((t) => {
          const I = icons[t.type] || Info
          return (
            <div key={t.id} className={`toast ${t.type}`}>
              <I size={17} strokeWidth={2.1} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{t.text}</span>
            </div>
          )
        })}
      </div>
    </ToastCtx.Provider>
  )
}

/* ---------- form field ---------- */
export function Field({ label, hint, children }) {
  return (
    <div className="field">
      {label && (
        <label>
          {label} {hint && <span className="hint"> — {hint}</span>}
        </label>
      )}
      {children}
    </div>
  )
}
