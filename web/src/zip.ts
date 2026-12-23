// A ZIP archive, stored without compression: enough to hand over every harness, or everything a
// harness is made from, in one download, and small enough not to need a library.
/** A file for an archive: text, written as UTF-8, or bytes as they are. */
export type Entry = { name: string; text: string } | { name: string; data: Uint8Array }

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zip(files: Entry[], when = new Date()): Uint8Array {
  const utf8 = new TextEncoder()
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)
  const date = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
  const chunks: Uint8Array[] = [], central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = utf8.encode(f.name), data = 'data' in f ? f.data : utf8.encode(f.text), crc = crc32(data)
    // shared by the local header and the central directory: version, UTF-8 names, stored, time, date, crc, sizes, name length
    const common = new DataView(new ArrayBuffer(26))
    common.setUint16(0, 20, true); common.setUint16(2, 0x0800, true); common.setUint16(4, 0, true)
    common.setUint16(6, time, true); common.setUint16(8, date, true); common.setUint32(10, crc, true)
    common.setUint32(14, data.length, true); common.setUint32(18, data.length, true); common.setUint16(22, name.length, true)
    const local = new Uint8Array(30 + name.length)
    new DataView(local.buffer).setUint32(0, 0x04034b50, true)
    local.set(new Uint8Array(common.buffer), 4); local.set(name, 30)
    const entry = new Uint8Array(46 + name.length), view = new DataView(entry.buffer)
    view.setUint32(0, 0x02014b50, true); view.setUint16(4, 20, true)
    entry.set(new Uint8Array(common.buffer), 6)
    view.setUint32(42, offset, true); entry.set(name, 46)
    chunks.push(local, data); central.push(entry)
    offset += local.length + data.length
  }
  const size = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22), view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true); view.setUint16(8, files.length, true); view.setUint16(10, files.length, true)
  view.setUint32(12, size, true); view.setUint32(16, offset, true)
  const out = new Uint8Array(offset + size + 22)
  let at = 0
  for (const c of [...chunks, ...central, end]) { out.set(c, at); at += c.length }
  return out
}

/** The files of an archive written by `zip`, each checked against its CRC. Compressed entries, which `zip`
 *  never writes, are refused rather than guessed at. */
export function unzip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('This is not a ZIP archive, or it is cut short.')
  const out: { name: string; data: Uint8Array }[] = []
  let at = view.getUint32(end + 16, true)
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw new Error('The archive\'s list of files is damaged.')
    const size = view.getUint32(at + 24, true), length = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length))
    if (view.getUint16(at + 10, true) !== 0) throw new Error(`${name} is compressed; only archives Kabelschau wrote can be read.`)
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = bytes.slice(from, from + size)
    if (data.length !== size || crc32(data) !== view.getUint32(at + 16, true)) throw new Error(`${name} is damaged.`)
    out.push({ name, data })
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return out
}
