import {open} from 'node:fs/promises'
import {join} from 'node:path'

export const fileLimit = 200 * 1024 * 1024
export function fail(status, message) { return Object.assign(new Error(message), {status}) }

/** Strict browser FormData subset. Never use a supplied filename as a path. */
export async function upload(req, dir, multipart, signal) {
  const max = multipart ? fileLimit * 2 + 32768 : fileLimit
  if (Number(req.headers['content-length']) > max) throw fail(413, '输入文件过大')
  const m = /^multipart\/form-data;\s*boundary=(?:"([a-z0-9'()+_,.\/:=?-]{1,70})"|([a-z0-9'()+_,.\/:=?-]{1,70}))$/i.exec(req.headers['content-type'] || '')
  if (multipart && !m) throw fail(415, '需要视频 multipart 表单')
  const marker = Buffer.from(`\r\n--${m?.[1] || m?.[2]}`)
  const files = {}
  let pending = Buffer.alloc(0), state = 'first', bytes = 0, size = 0, limit=fileLimit, handle
  const start = async key => {
    if (files[key]) throw fail(400, '重复的文件字段')
    files[key] = join(dir, key)
    handle = await open(files[key], 'wx', 0o600)
    size = 0;limit=key==='shot'?128:fileLimit
  }
  const write = async data => {
    size += data.length
    if (size > limit) throw fail(413, '表单字段超过大小限制')
    if (data.length) await handle.writeFile(data)
  }
  try {
    if (!multipart) await start('source')
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      signal.throwIfAborted()
      bytes += chunk.length
      if (bytes > max) throw fail(413, '输入文件过大')
      if (!multipart) { await write(chunk); continue }
      pending = Buffer.concat([pending,chunk])
      while (true) {
        if (state === 'first') {
          if (pending.length < marker.length) break
          if (!pending.subarray(0,marker.length).equals(Buffer.concat([marker.subarray(2),Buffer.from('\r\n')])))
            throw fail(400,'表单起始边界无效')
          pending = pending.subarray(marker.length); state = 'headers'
        } else if (state === 'headers') {
          const end = pending.indexOf('\r\n\r\n')
          if (end > 8192 || (end < 0 && pending.length > 8192)) throw fail(400,'表单头过长')
          if (end < 0) break
          const headers = pending.subarray(0,end).toString('latin1').split('\r\n')
          const disp = headers.filter(line=>/^content-disposition:/i.test(line))
          const field = /^content-disposition:\s*form-data;\s*name="(rendered|source|alpha|shot)"(;\s*filename="[^"\r\n]*")?$/i.exec(disp[0] || '')
          if (disp.length !== 1 || !field || !['rendered','source','alpha','shot'].includes(field[1]) ||
            (field[1]==='shot')===!!field[2]) throw fail(400,'无效的文件字段')
          await start(field[1]); pending = pending.subarray(end+4); state = 'file'
        } else if (state === 'file') {
          const end = pending.indexOf(marker)
          if (end < 0) {
            const cut = Math.max(0,pending.length-marker.length+1)
            await write(pending.subarray(0,cut)); pending = pending.subarray(cut); break
          }
          if (pending.length < end+marker.length+2) {
            await write(pending.subarray(0,end)); pending = pending.subarray(end); break
          }
          const suffix = pending.subarray(end+marker.length,end+marker.length+2).toString()
          if (suffix !== '--' && suffix !== '\r\n') {
            await write(pending.subarray(0,end+2)); pending = pending.subarray(end+2); continue
          }
          await write(pending.subarray(0,end)); await handle.close(); handle = undefined
          if (!size) throw fail(400,'文件为空')
          pending = pending.subarray(end+marker.length+2)
          state = suffix === '--' ? 'done' : 'headers'
        } else {
          if (pending.length > 2) throw fail(400,'表单结束标记无效')
          break
        }
      }
    }
    // v1: source + fully rendered video. overlayPlanes:1: source + rendered
    // (straight color VP8) + alpha (gray VP8) + shot (bounded JSON text).
    const valid=files.rendered && (!!files.alpha===!!files.shot)
    if (multipart && (state !== 'done' || !valid || !files.source ||
        (pending.length && pending.toString() !== '\r\n'))) throw fail(400,'文件表单不完整')
    if (!bytes) throw fail(400,'文件为空')
    return files
  } finally { await handle?.close() }
}
