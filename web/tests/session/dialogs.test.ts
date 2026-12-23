// The one dialog state: one dialog at a time, and what comes back late closes only the dialog it belongs to.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Dialogs } from '../../src/session/dialogs'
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
