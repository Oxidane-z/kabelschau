import { useState } from 'react'
import type { Paper } from '../formboard'
import { left } from './panels'

/** What is made on sheets of paper. */
export type OnPaper = 'drawing' | 'formboard'
const USUAL: Record<OnPaper, Paper> = { drawing: 'A3', formboard: 'A4' }

/** The paper a person chose for it the last time, wherever that was: the dialog of the one and that of the whole package
 *  ask with it. It is kept in this browser, and is nothing of the design. */
export function usePaper(of: OnPaper): [Paper, (paper: Paper) => void] {
  const key = `kabelschau.paper.${of}`
  const [paper, set] = useState<Paper>(() => { const kept = left.getItem(key); return kept === 'A4' || kept === 'A3' ? kept : USUAL[of] })
  return [paper, next => { set(next); left.setItem(key, next) }]
}
