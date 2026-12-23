import type { Refusal } from './types'

export const refuse = (code: string, message: string, where?: string, details?: unknown): Refusal =>
  ({ ok: false, code, message, ...(where ? { where } : {}), ...(details === undefined ? {} : { details }) })

export const notFound = (what: string, id: string): Refusal => refuse('not-found', `There is no ${what} ${id}.`, id)
