// The editor's icons: 18 px line drawings on a 24 px grid, coloured by the text around them.
const paths: Record<string, string> = {
  select: 'M5 3l13 8-6 1.5L9.5 19z',
  hand: 'M8 12V6.5a1.5 1.5 0 013 0V11m0-5.5v-1a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v8.5c0 3.6-2.4 6.5-6 6.5-2.6 0-4-1.2-5.2-3.2L4 14.500c-.7-1.2.9-2.5 2-1.500L8 15',
  parts: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM16.5 13v6M13.5 16h6',
  library: 'M5 4v16M9 4v16M13 5l5 14M4 20h16',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 000 10h2',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  export: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  moon: 'M20 14.500A8 8 0 019.5 4 8 8 0 1020 14.500z',
  help: 'M9.5 9a2.5 2.5 0 114 2c-1 .7-1.5 1.3-1.5 2.500M12 17.500v.01M12 3a9 9 0 100 18 9 9 0 000-18z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  chevron: 'M8 10l4 4 4-4',
  close: 'M6 6l12 12M18 6L6 18',
  node: 'M12 9a3 3 0 100 6 3 3 0 000-6zM3 12h6M15 12l5-5M15 12l5 5',
  plug: 'M7 8h10v8H7zM9.5 4v4M14.5 4v4M12 16v4',
  search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.500L20 20',
}

export function Icon({ name, size = 18 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? ''} />
    </svg>
  )
}
