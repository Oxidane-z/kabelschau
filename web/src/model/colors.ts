// Wire colours (DIN/IEC two-letter codes, as the Python renderer reads them).
export const WIRE_COLORS: Record<string, string> = {
  BK: '#000000', WH: '#ffffff', GY: '#999999', PK: '#ff66cc', RD: '#ff0000', OG: '#ff8000',
  YE: '#ffff00', GN: '#00c000', TQ: '#00ffff', BU: '#0066ff', VT: '#8000ff', BN: '#895956',
}
/** What each colour is called, those that only a file may have among them. */
export const COLOR_NAMES: Record<string, string> = {
  BK: 'black', WH: 'white', GY: 'grey', PK: 'pink', RD: 'red', OG: 'orange', YE: 'yellow', GN: 'green',
  TQ: 'turquoise', BU: 'blue', VT: 'violet', BN: 'brown',
  OL: 'olive', LB: 'light blue', BG: 'beige', IV: 'ivory', SL: 'slate', CU: 'copper', SN: 'tin', SR: 'silver', GD: 'gold',
}
/** Whether the engine knows a colour (`_known_color` in values.py): a code, two or more with /, : or - between them, or a hex colour. */
export const knownColor = (color: string): boolean => {
  const parts = color.trim().split(/[/:-]/).filter(Boolean)
  return color.trim().startsWith('#') || (parts.length > 0 && parts.every(p => Object.keys(COLOR_NAMES).includes(p.toUpperCase())))
}
/** Codes a file may use that the colour picker does not offer: drawn as the Python renderer draws them. */
const MORE_COLORS: Record<string, string> = {
  OL: '#708000', LB: '#a0dfff', BG: '#ceb673', IV: '#f5f0d0', SL: '#708090', CU: '#d6775e',
  SN: '#aaaaaa', SR: '#84878c', GD: '#ffcf80',
}
export const wireCss = (color?: string): string => {
  if (!color) return '#b8c2c9'
  if (color.startsWith('#')) return color.split(':')[0]
  const code = color.slice(0, 2).toUpperCase()
  return WIRE_COLORS[code] ?? MORE_COLORS[code] ?? '#b8c2c9'
}
