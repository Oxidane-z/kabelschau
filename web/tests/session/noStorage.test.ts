// A browser that gives a page no storage at all, as one does that refuses all cookies: every use of it throws.
import { expect, it, vi } from 'vitest'
import { type FakeElement, openPage, type } from '../dom'

it('the editor starts and works, and says that nothing is saved', async () => {
  const { root } = openPage()
  for (const which of ['localStorage', 'sessionStorage'])
    Object.defineProperty(globalThis, which, { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError') } })
  const { flushSync } = await import('react-dom'), { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { App } = await import('../../src/App')
  const app = createRoot(root as unknown as Element), button = (name: string) => root.querySelectorAll('button').find((b: FakeElement) => b.getAttribute('aria-label') === name)!
  flushSync(() => app.render(createElement(App)))
  expect(root.querySelector('.app')).toBeTruthy()
  for (const name of ['Light or dark look', 'Light or dark look', 'Inspector', 'Harnesses', 'Pin tables']) flushSync(() => button(name).click())
  flushSync(() => { type(root.querySelector('input.docname'), 'Loom'); root.querySelector('input.docname').blur() })
  await vi.waitFor(() => expect(root.querySelector('.save-state').textContent).toBe('Save failed · download YAML'))
  expect(root.querySelector('input.docname').value).toBe('Loom')
  flushSync(() => app.unmount())
}, 30_000)
