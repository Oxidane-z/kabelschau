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

it('writes the mates after the wires, and the System view, the confirmations, the review and the parent after the bindings, as the command line does', () => {
  // the editor adds the sections every design has (name, connectors, topology ...); from the wires on, the text is the same
  const from = (text: string) => text.slice(text.indexOf('wires:'))
  expect(from(toYaml(fromYaml(LATER_SECTIONS)))).toBe(from(LATER_SECTIONS))
})
