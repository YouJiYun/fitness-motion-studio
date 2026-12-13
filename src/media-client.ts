export async function nativeTranscode(blob: Blob, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch('/api/local-transcode', {
    method: 'POST', mode: 'same-origin', redirect: 'error', body: blob, signal,
    headers: {'Content-Type': 'application/octet-stream'}
  })
  if (!res.ok) {
    const failure = await res.json().catch(() => null)
    throw new Error(failure?.error || `本机转换失败（HTTP ${res.status}）`)
  }
  if (res.headers.get('content-type')?.split(';')[0] !== 'video/mp4')
    throw new Error('当前预览服务未提供本机媒体转换')
  const out = await res.blob()
  if (!out.size) throw new Error('本机转换未产生视频')
  return out
}
