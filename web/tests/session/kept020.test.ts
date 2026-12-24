// The page opened in a browser that used 0.2.0 last: `browser.json` is what the page of 0.2.0 kept (see release020.test.ts).
import { beforeAll, expect, it } from 'vitest'
import { toYaml } from '../../src/files'
import { fromDraft } from '../../src/persist'
import { type Page, fixture, openEditor } from './page'

const kept = JSON.parse(fixture('tests/fixtures/release-0.2.0/browser.json')) as Record<string, string>
let p: Page
beforeAll(async () => { p = await openEditor([], { flags: kept, size: [1440, 900] }); await p.checked() }, 90_000)
const on = (name: string) => p.button(name).getAttribute('aria-pressed')

it('looks as it was left: dark, every pin table, the harnesses beside it and no inspector', () => {
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(['Pin tables', 'Inspector', 'Harnesses', 'Parts'].map(on)).toEqual(['true', 'false', 'true', 'false'])
  expect(p.root.querySelector('.inspector')).toBeNull()
})

it('lists the harnesses and has the one open that was', () => {
  const rows = p.root.querySelector('.harnesses').querySelectorAll('[role="option"]')
  expect(rows.map(e => [e.querySelector('.hl-title').textContent, e.getAttribute('aria-selected')])).toEqual([['Short lead', 'false'], ['Bench harness', 'true'], ['Untitled harness', 'false']])
  expect(p.root.querySelector('input.docname').value).toBe('Bench harness')
  expect(toYaml(p.stored())).toBe(fixture('tests/fixtures/release-0.2.0/bench.yaml').replace(/\r\n/g, '\n'))
})

it('has the model of one\'s own in Parts', () => {
  p.click(p.button('Parts'))
  expect(p.root.querySelector('.parts').textContent).toContain('Bench plug, 2 ways')
})

it('says nothing was lost, and keeps every harness as it was', () => {
  expect(p.root.querySelector('.kept')).toBeNull()
  for (const [k, v] of Object.entries(kept)) if (k.startsWith('kabelschau.harness.')) expect(toYaml(fromDraft(localStorage.getItem(k)!)), k).toBe(toYaml(fromDraft(v)))
})
