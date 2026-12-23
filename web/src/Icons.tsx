// The editor's icons: 18 px line drawings on a 24 px grid, coloured by the text around them.
const paths: Record<string, string> = {
  inspector: 'M3 4h18v16H3zM14 4v16M17 8h1M17 12h1',
  check: 'M5 12l4 4L19 6',
  harness: 'M3 7h5a4 4 0 014 4v2a4 4 0 004 4h5M12 12h9M3 17h4',
  pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  warning: 'M12 3L2 20h20zM12 9v4M12 16v.2',
  nets: 'M3 10h4v4H3zM17 3h4v4h-4zM17 17h4v4h-4zM7 12h5V5h5M12 12v7h5',
  save: 'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-7h8v7',
  open: 'M3 18V5h7l2 3h8v3M3 19l3-8h16l-3 8z',
  route: 'M3 6h5v5H3zM16 13h5v5h-5zM8 8.5h8a2 2 0 0 1 0 4H9a2 2 0 0 0 0 4h7',
  select: 'M5 3l13 8-6 1.5L9.5 19z',
  hand: 'M8 12V6.5a1.5 1.5 0 013 0V11m0-5.5v-1a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v8.5c0 3.6-2.4 6.5-6 6.5-2.6 0-4-1.2-5.2-3.2L4 14.500c-.7-1.2.9-2.5 2-1.500L8 15',
  parts: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM16.5 13v6M13.5 16h6',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2',
  redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 000 10h2',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  export: 'M12 3v12M7 10l5 5 5-5M5 20h14',
  calc: 'M5 3h14v18H5zM8 7h8M8 12h.2M12 12h.2M16 12h.2M8 16.500h.2M12 16.500h.2M16 16.500h.2',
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
