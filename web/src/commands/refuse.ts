import type { Refusal } from './types'

export const refuse = (code: string, message: string, where?: string): Refusal =>
  ({ ok: false, code, message, ...(where ? { where } : {}) })

export const notFound = (what: string, id: string): Refusal => refuse('not-found', `There is no ${what} ${id}.`, id)
