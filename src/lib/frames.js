/**
 * Client-side video frame capture.
 * Loads the video in an off-screen element, seeks to each timestamp and
 * draws the frame to a canvas -> JPEG data URLs. No backend involved.
 */

const videoCache = new Map() // src -> Promise<HTMLVideoElement>

function getVideo(src) {
  if (!videoCache.has(src)) {
    videoCache.set(
      src,
      new Promise((resolve, reject) => {
        const v = document.createElement('video')
        v.muted = true
        v.preload = 'auto'
        v.crossOrigin = 'anonymous'
        v.src = src
        const onErr = () => reject(new Error('Could not load video for capture'))
        v.addEventListener('error', onErr)
        v.addEventListener('loadedmetadata', () => resolve(v), { once: true })
        v.load()
      }),
    )
  }
  return videoCache.get(src)
}

function seekTo(video, t) {
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      cleanup()
      // wait one presented frame if supported, so drawImage gets the new frame
      if (video.requestVideoFrameCallback) {
        let done = false
        const to = setTimeout(() => { if (!done) { done = true; resolve() } }, 350)
        video.requestVideoFrameCallback(() => {
          if (!done) { done = true; clearTimeout(to); resolve() }
        })
      } else {
        setTimeout(resolve, 60)
      }
    }
    const cleanup = () => video.removeEventListener('seeked', finish)
    video.addEventListener('seeked', finish)
    const safety = setTimeout(finish, 3000)
    void safety
    video.currentTime = t
  })
}

// serialize captures per source — a single <video> can only seek one place at a time
const queues = new Map()

/** Capture one frame at time t. Returns a JPEG data URL. */
export function captureFrame(src, t, width = 880) {
  const prev = queues.get(src) || Promise.resolve()
  const job = prev
    .catch(() => {})
    .then(async () => {
      const video = await getVideo(src)
      const target = Math.min(Math.max(0.1, t), Math.max(0.1, (video.duration || t) - 0.15))
      await seekTo(video, target)
      const w = Math.min(width, video.videoWidth || width)
      const scale = w / (video.videoWidth || w)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = Math.round((video.videoHeight || w * 0.5625) * scale)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg', 0.85)
    })
  queues.set(src, job)
  return job
}

/** Duration (seconds) of a video source. */
export async function getVideoDuration(src) {
  const v = await getVideo(src)
  return v.duration
}
