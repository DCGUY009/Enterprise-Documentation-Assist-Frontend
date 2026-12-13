import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Play, Pause, RotateCcw, RotateCw, Volume2, VolumeX, Captions, Maximize, Camera } from 'lucide-react'
import { fmtTime, clamp } from '../lib/utils.js'

/**
 * Custom video player with a marker rail on the timeline.
 * markers: [{ id, t, status: proposed|accepted|removed, origin: ai|user }]
 */
export const VideoPlayer = forwardRef(function VideoPlayer(
  { src, vttUrl, duration: durationHint, markers = [], selectedId, onSelectMarker, onMarkFrame },
  ref,
) {
  const videoRef = useRef(null)
  const wrapRef = useRef(null)
  const timelineRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(durationHint || 0)
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(1)
  const [captions, setCaptions] = useState(false)

  useImperativeHandle(ref, () => ({
    seek(t, { play = false } = {}) {
      const v = videoRef.current
      if (!v) return
      v.currentTime = clamp(t, 0, duration || t)
      if (play) v.play()
    },
    pause: () => videoRef.current?.pause(),
    getTime: () => videoRef.current?.currentTime ?? 0,
  }), [duration])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const track = v.textTracks?.[0]
    if (track) track.mode = captions ? 'showing' : 'hidden'
  }, [captions])

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    v.paused ? v.play() : v.pause()
  }

  const skip = (dt) => {
    const v = videoRef.current
    if (v) v.currentTime = clamp(v.currentTime + dt, 0, duration)
  }

  const cycleRate = () => {
    const rates = [1, 1.25, 1.5, 2, 0.75]
    const next = rates[(rates.indexOf(rate) + 1) % rates.length]
    videoRef.current.playbackRate = next
    setRate(next)
  }

  const scrubTo = (clientX) => {
    const el = timelineRef.current
    const v = videoRef.current
    if (!el || !v || !duration) return
    const r = el.getBoundingClientRect()
    const frac = clamp((clientX - r.left) / r.width, 0, 1)
    v.currentTime = frac * duration
  }

  const onTimelineDown = (e) => {
    if (e.target.closest('.vp-marker')) return
    scrubTo(e.clientX)
    const move = (ev) => scrubTo(ev.clientX)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const onKey = (e) => {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return
    if (e.code === 'Space' || e.key === 'k') { e.preventDefault(); toggle() }
    if (e.key === 'ArrowLeft') { e.preventDefault(); skip(-5) }
    if (e.key === 'ArrowRight') { e.preventDefault(); skip(5) }
    if (e.key === 'm') setMuted((m) => !m)
  }

  const pct = duration ? (time / duration) * 100 : 0
  const visMarkers = markers.filter((m) => m.status !== 'removed')

  return (
    <div className="vp" ref={wrapRef} tabIndex={0} onKeyDown={onKey}>
      <video
        ref={videoRef}
        src={src}
        crossOrigin="anonymous"
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.target.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.target.duration)}
        muted={muted}
      >
        {vttUrl && <track kind="captions" srcLang="en" label="English" src={vttUrl} default={false} />}
      </video>

      <div className="vp-controls">
        <div className="vp-timeline" ref={timelineRef} onPointerDown={onTimelineDown}>
          {visMarkers.map((m) => {
            const cls = m.origin === 'user' ? 'user' : m.status === 'accepted' ? 'accepted' : 'proposed'
            return (
              <span
                key={m.id}
                className={`vp-marker ${cls} ${selectedId === m.id ? 'sel' : ''}`}
                style={{ left: `${duration ? (m.t / duration) * 100 : 0}%` }}
                title={`${fmtTime(m.t)} — ${m.title || 'moment'}`}
                onClick={(e) => { e.stopPropagation(); onSelectMarker?.(m.id) }}
              />
            )
          })}
          <div className="vp-track">
            <div className="vp-fill" style={{ width: `${pct}%` }} />
            <div className="vp-thumb" style={{ left: `${pct}%` }} />
          </div>
        </div>

        <div className="vp-buttons">
          <button className="vp-btn primary" onClick={toggle} data-tip={playing ? 'Pause (space)' : 'Play (space)'}>
            {playing ? <Pause size={17} /> : <Play size={17} style={{ marginLeft: 2 }} />}
          </button>
          <button className="vp-btn" onClick={() => skip(-10)} data-tip="Back 10s"><RotateCcw size={15} /></button>
          <button className="vp-btn" onClick={() => skip(10)} data-tip="Forward 10s"><RotateCw size={15} /></button>
          <span className="vp-time">{fmtTime(time)} <span>/ {fmtTime(duration)}</span></span>
          <div className="vp-spacer" />
          {onMarkFrame && (
            <button className="vp-add-btn" onClick={() => { videoRef.current?.pause(); onMarkFrame(videoRef.current?.currentTime ?? time) }}>
              <Camera size={14} strokeWidth={2.1} /> Mark this frame
            </button>
          )}
          <button className="vp-rate" onClick={cycleRate} data-tip="Playback speed">{rate}×</button>
          <button className={`vp-btn ${captions ? 'primary' : ''}`} onClick={() => setCaptions((c) => !c)} data-tip="Captions">
            <Captions size={17} />
          </button>
          <button className="vp-btn" onClick={() => setMuted((m) => !m)} data-tip={muted ? 'Unmute (m)' : 'Mute (m)'}>
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button className="vp-btn" onClick={() => wrapRef.current?.querySelector('video')?.requestFullscreen?.()} data-tip="Fullscreen">
            <Maximize size={15} />
          </button>
        </div>
      </div>
    </div>
  )
})
