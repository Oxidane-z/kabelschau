// The one dialog state: one dialog at a time, and what comes back late closes only the dialog it belongs to.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Dialogs } from '../../src/session/dialogs'
import { emptyDoc } from '../../src/model/types'
import { openPage } from '../dom'

let now: Dialogs, act: (step: () => void) => void
beforeAll(async () => {
  const { root } = openPage()
  const { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { useDialog } = await import('../../src/session/dialogs')
  act = (await import('react-dom')).flushSync
  const Holds = () => { now = useDialog(); return null }
  act(() => createRoot(root as unknown as Element).render(createElement(Holds)))
})

describe('the open dialog', () => {
  it('is none at first, then the one opened last', () => {
    expect(now.dialog.kind).toBe('none')
    act(() => now.open({ kind: 'help' }))
    act(() => now.open({ kind: 'library' }))
    expect(now.dialog.kind).toBe('library')
    act(() => now.close())
    expect(now.dialog.kind).toBe('none')
  })
  it('stays, when the one before it is done late', () => {
    act(() => now.open({ kind: 'package' }))
    const { close } = now                          // held by work that takes a while
    act(() => now.open({ kind: 'releases' }))
    act(() => close())
    expect(now.dialog.kind).toBe('releases')
    act(() => now.close())
  })
  it('stays, also when it is of the same kind: opened again, it is another', () => {
    act(() => now.open({ kind: 'package' }))
    const { close } = now
    act(() => now.close())
    act(() => now.open({ kind: 'package' }))
    act(() => close())
    expect(now.dialog.kind).toBe('package')
  })
})

describe('the dialog of the package', () => {
  /** What it answers, and what it opened, with the check of the design as given. */
  const ask = async (engine: { state?: string; error?: string; report?: object | null; stale?: boolean }) => {
    const { saving } = await import('../../src/session/saving'), opened: string[] = [], said: string[] = []
    const files = saving({ store: { doc: emptyDoc() }, engine: { state: 'ready', error: '', report: {}, stale: false, ...engine }, notices: { say: (x: string) => { said.push(x) } }, dialog: (d: { kind: string }) => { opened.push(d.kind) } } as never)
    return [files.askPackage(), opened, said]
  }
  // the answer is what view.dialog says to a program, and what its runner says to a person: it is not said twice
  it('opens once the design is checked, and answers why not before', async () => {
    expect(await ask({})).toEqual([undefined, ['package'], []])
    for (const not of [{ stale: true }, { report: null }]) expect(await ask(not)).toEqual(['Still checking the wiring. Try again when the check finishes.', [], []])
    for (const not of [{ error: 'x' }, { state: 'failed' }]) expect(await ask(not)).toEqual(['The package is unavailable. Check Problems for details.', [], []])
  })
})
