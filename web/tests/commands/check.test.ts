import { describe, expect, it } from 'vitest'
import { check } from '../../src/commands/check'
import type { Schema } from '../../src/commands/types'

const said = (s: Schema, v: unknown, at = 'x') => check(s, v, at)?.message ?? null

describe('the arguments of a call', () => {
  it.each<[Schema, unknown[], unknown[]]>([
    [{ type: 'string', minLength: 1 }, ['a'], ['', 1, null, ['a'], undefined]],
    [{ type: 'number', exclusiveMinimum: 0 }, [0.1, 5], [0, -1, '5', NaN, Infinity]],
    [{ type: 'integer', minimum: 1 }, [1, 9], [0, 1.5]],
    [{ type: ['boolean', 'null'] }, [true, false, null], [0, 'true']],
    [{ enum: ['left', 'right', null] }, ['left', null], ['up', undefined]],
    [{ anyOf: [{ type: 'number' }, { enum: ['s'] }] }, [2, 's'], ['t', null]],
    [{ type: 'array', items: { type: 'string' }, minItems: 1 }, [['a', 'b']], [[], [1], 'a', { 0: 'a' }]],
    [{ type: 'object', properties: { a: { type: 'number' } }, required: ['a'], additionalProperties: false }, [{ a: 1 }], [{}, { a: 1, b: 2 }, { a: '1' }, [], null, new Date(), JSON.parse('{"a":1,"__proto__":{}}')]],
    [{ type: 'object', additionalProperties: { type: 'string' } }, [{}, { 1: 'b' }], [{ 1: 2 }]],
    [{}, [1, 'a', null, {}], []],
  ])('%j', (schema, right, wrong) => {
    for (const v of right) expect(check(schema, v), JSON.stringify(v)).toBeNull()
    for (const v of wrong) expect(check(schema, v), String(JSON.stringify(v))).not.toBeNull()
  })
  it('are told what is wrong and where', () => {
    expect(said({ type: ['number', 'null'] }, '22', 'awg')).toBe('awg has to be a number or null, not "22".')
    expect(said({ enum: ['left', 'right'] }, 'up', 'how')).toBe('how has to be one of left, right, not "up".')
    const wires: Schema = { type: 'object', properties: { set: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false } } } }
    expect(check(wires, { set: [{ id: 'W1' }, { id: 2 }] })).toEqual({ where: 'set[1].id', message: 'set[1].id has to be a text, not 2.' })
    expect(check(wires, { set: [{ name: 'W1' }] })).toEqual({ where: 'set[0].name', message: 'There is no argument set[0].name: it takes id.' })
  })
})
