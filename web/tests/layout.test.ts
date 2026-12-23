import { expect, it } from 'vitest'
import { fromYaml, toYaml } from '../src/store'

// tests/test_cli_yaml.py holds the command line's writer to the same text (LATER_SECTIONS)
const LATER_SECTIONS = `kabelschau: 4
wires:
  - {id: W1, from: J1.1, to: J2.1}
mates:
  - {from: J2, to: J3, direction: forward, pins: {'1': 2, '2': 1}}
  - {from: J4, to: J5, direction: both}
loads:
  - {id: LD1, supply: [J1.1, J2.1], return: [J2.2, J1.2], amps: 2}
bindings:
  - {interface: fc/J1, connector: J1, pins: {'1': 1}}
system_view:
  devices:
    fc: [40, 40]
    sensor: [540, 160]
  connectors:
    X9: [640, 40]
confirmations:
  - {rule: net-mismatch, wires: [W1], fingerprint: 0123abcd0123abcd, by: A. Tester, why: names differ only, date: '2026-12-22'}
review:
  by: R. Viewer
  why: checked against both boards
  date: '2026-12-23'
  fingerprint: 4567abcd4567abcd
  rules: 89abcdef89abcdef
  exceptions:
    - {rule: net-mismatch, wires: [W1], fingerprint: 0123abcd0123abcd, by: A. Tester, why: names differ only, date: '2026-12-22'}
parent:
  name: Sensor cable
  revision: A
  source_sha256: a1b2
  package_sha256: c3d4
`

// ... and to this one (LOOSE_ENDS)
const LOOSE_ENDS = `splices: []
loose_ends:
  - {id: LE1, at: B1, finish: soldered, strip_mm: 2.5, goes_to: cell 1 +}
  - {id: LE2, at: B1}
cables:
  - {id: K1, shield: true}
wires:
  - {id: W1, from: J1.1, to: LE1, cable: K1, core: 1}
  - {id: W2, from: J1.2, to: LE2, cable: K1, core: 2}
`

it('writes the loose ends after the splices, as the command line does', () => {
  expect(toYaml(fromYaml(`kabelschau: 2\n${LOOSE_ENDS}`))).toContain(LOOSE_ENDS)
  expect(toYaml(fromYaml(`kabelschau: 2\n${LOOSE_ENDS}`)).startsWith('kabelschau: 2\n')).toBe(true)
})

it('writes the mates after the wires, and the System view, the confirmations, the review and the parent after the bindings, as the command line does', () => {
  // the editor adds the sections every design has (name, connectors, topology ...); from the wires on, the text is the same
  const from = (text: string) => text.slice(text.indexOf('wires:'))
  expect(from(toYaml(fromYaml(LATER_SECTIONS)))).toBe(from(LATER_SECTIONS))
})

// ... and to this one (FINISHED_CABLES)
const FINISHED_CABLES = `cables:
  - {id: K1, type: 2 x 28 AWG, maker: Lapp, part: '0035800'}
finished_cables:
  - {id: F1, ends: [J1, J2], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 304.8}
  - {id: F2, ends: [J3, B1], part: '0123'}
parts:
  - {item: cable tie, qty: 12, network: Power}
wires:
  - {id: W1, from: J1.1, to: J2.1}
  - {id: W2, from: J2.2, to: J3.1, awg: 26, color: RD, maker: Acme, part: M22759/33-26}
`

it('writes the finished cables after the cables, in format 5, as the command line does', () => {
  const text = toYaml(fromYaml(`kabelschau: 5\n${FINISHED_CABLES}`))
  expect(text).toContain(FINISHED_CABLES)
  expect(text.startsWith('kabelschau: 5\n')).toBe(true)
})
