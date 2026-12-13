import React from 'react'
import {
  MonitorPlay, Wrench, Handshake, GraduationCap, ShieldAlert, ArrowRightLeft,
  Network, Users, Workflow, PenLine,
} from 'lucide-react'
import { JOB_TYPES } from '../data/mock.js'

export const TYPE_ICONS = {
  demo: MonitorPlay,
  install: Wrench,
  engagement: Handshake,
  training: GraduationCap,
  kt: ArrowRightLeft,
  troubleshooting: ShieldAlert,
  architecture: Network,
  meeting: Users,
  process: Workflow,
  other: PenLine,
}

/** Coloured square icon for a session type (falls back to the demo look). */
export function SessionTypeIcon({ type, size = 30, iconSize = 16, className = 'tc-ic' }) {
  const T = JOB_TYPES[type] || JOB_TYPES.demo
  const Icon = TYPE_ICONS[type] || MonitorPlay
  return (
    <span className={className} style={{ color: T.color, background: T.bg, width: size, height: size }}>
      <Icon size={iconSize} strokeWidth={2} />
    </span>
  )
}
