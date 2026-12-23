import { useEffect, useState } from 'react'
import { sha256 } from '../package'
import { type ReleaseInfo, Taken } from '../releases'

// Where the releases are kept (releases.ts makes them): a database of their own in this browser, apart from the
// drafts the editor saves as you work, with one entry per name and revision, written once and never again. That is
// the database's own rule (`add`), so it holds between two tabs as well. The package downloaded at release is the
// copy to rely on: what a browser keeps goes when its data is cleared.

const NAME = 'kabelschau.releases', INFO = 'info', PACKAGES = 'packages'
const news = () => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME))

const because = (e: unknown): Error => {
  const { name, message } = (e ?? {}) as { name?: string; message?: string }
  return new Error(name === 'QuotaExceededError' ? 'its storage is full' : `it does not allow it (${message || name || 'no reason given'})`)
}
const open = () => new Promise<IDBDatabase>((ok, fail) => {
  try {
    const r = indexedDB.open(NAME, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(INFO, { keyPath: 'key' }); r.result.createObjectStore(PACKAGES) }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(because(r.error))
    r.onblocked = () => fail(new Error('another tab holds its storage: close it and try again'))
  } catch (e) { fail(because(e)) }
})
/** One request, or several at once, done when the browser has them on disk. */
async function inStore<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, fail) => {
      const t = db.transaction([INFO, PACKAGES], mode, { durability: 'strict' }), r = work(t)
      t.oncomplete = () => ok(r.result)
      t.onabort = () => fail(t.error?.name === 'ConstraintError' ? new Taken() : because(t.error))
    })
  } catch (e) { throw e instanceof Error && !('code' in e) ? e : because(e) } finally { db.close() }
}

export const keptReleases = async (): Promise<ReleaseInfo[]> =>
  (await inStore('readonly', t => t.objectStore(INFO).getAll() as IDBRequest<ReleaseInfo[]>)).sort((a, b) => b.released.localeCompare(a.released))

/** The package of a release, as it was written; throws when it is gone or is not what was kept. */
export async function keptPackage(info: ReleaseInfo): Promise<Uint8Array> {
  const data = await inStore('readonly', t => t.objectStore(PACKAGES).get(info.key) as IDBRequest<Uint8Array | undefined>)
  if (!data) throw new Error(`The package of revision ${info.revision} is not in this browser any more.`)
  if (await sha256(data) !== info.sha256) throw new Error(`The package of revision ${info.revision} kept in this browser is damaged. Use the one downloaded when it was released.`)
  return data
}

/** Keep a release, both parts of it or neither. `Taken` when its name and revision are, whichever tab took them. */
export async function keep(info: ReleaseInfo, zip: Uint8Array): Promise<void> {
  try {
    await inStore('readwrite', t => { t.objectStore(PACKAGES).add(zip, info.key); return t.objectStore(INFO).add(info) })
  } catch (e) {
    throw e instanceof Taken ? new Taken(`Revision ${info.revision} of ${info.name} is released already, and a release is never written over. Make a new revision of it.`) : e
  }
  await keptPackage(info)                                      // read back, as it will be when it is needed
  const n = news()
  n?.postMessage(info.key)
  n?.close()
  void navigator.storage?.persist?.().catch(() => false)       // asked not to clear it when space runs short
}

/** The releases kept in this browser, those another tab makes too; `error` when they cannot be read. */
export function useReleases() {
  const [kept, setKept] = useState<{ list: ReleaseInfo[]; error: string }>({ list: [], error: '' })
  const reload = () => keptReleases().then(list => setKept({ list, error: '' }),
    e => setKept(k => ({ ...k, error: `This browser cannot show the releases it keeps: ${(e as Error).message}.` })))
  useEffect(() => {
    void reload()
    const n = news()
    if (n) n.onmessage = () => void reload()
    return () => n?.close()
  }, [])
  return { ...kept, reload }
}
