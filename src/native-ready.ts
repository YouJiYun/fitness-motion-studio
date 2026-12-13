/** Call at loadeddata or later; a paused first frame need not have been presented. */
export function nativeReady(video: HTMLVideoElement): boolean {
  if (video.error || video.readyState < 2 || !video.videoWidth || !video.videoHeight ||
      !Number.isFinite(video.duration) || video.duration <= 0) return false
  try {
    const canvas = video.ownerDocument.createElement('canvas')
    canvas.width = canvas.height = 16
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    ctx.drawImage(video, 0, 0, 16, 16)
    return true
  } catch { return false }
}
