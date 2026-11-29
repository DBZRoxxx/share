/**
 * Sheet formulas: `10 + @corpo * 2`, `mod(@des)`, `floor(@nivel / 2) + @des_mod`.
 * A small safe parser (no eval): numbers, `@key` references, + - * /,
 * parentheses and a few functions. References are resolved by the caller.
 */

export const FORMULA_MAX = 200

type Node =
  | { t: 'num'; v: number }
  | { t: 'ref'; key: string }
  | { t: 'neg'; e: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { t: 'call'; fn: string; args: Node[] }

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  floor: (x = 0) => Math.floor(x),
  ceil: (x = 0) => Math.ceil(x),
  round: (x = 0) => Math.round(x),
  abs: (x = 0) => Math.abs(x),
  min: (...xs) => (xs.length ? Math.min(...xs) : 0),
  max: (...xs) => (xs.length ? Math.max(...xs) : 0),
  /** D&D-style modifier of a score: floor((x - 10) / 2). */
  mod: (x = 10) => Math.floor((x - 10) / 2),
}

export class FormulaError extends Error {}

/** Parses a formula; throws FormulaError with a message in Portuguese. */
export function parseFormula(source: string): Node {
  if (source.length > FORMULA_MAX) throw new FormulaError('Fórmula longa demais')
  const tokens = source.match(/\s*(@[a-z][a-z0-9_]*|\d+(?:\.\d+)?|[a-z]+|[-+*/(),])\s*/gy)
  if (!tokens || tokens.join('').length !== source.length) {
    throw new FormulaError('Fórmula com caracteres inválidos')
  }
  const list = tokens.map((t) => t.trim())
  let i = 0
  const peek = () => list[i]
  const take = () => list[i++]

  const expr = (): Node => {
    let node = term()
    while (peek() === '+' || peek() === '-') {
      const op = take() as '+' | '-'
      node = { t: 'bin', op, a: node, b: term() }
    }
    return node
  }
  const term = (): Node => {
    let node = factor()
    while (peek() === '*' || peek() === '/') {
      const op = take() as '*' | '/'
      node = { t: 'bin', op, a: node, b: factor() }
    }
    return node
  }
  const factor = (): Node => {
    if (peek() === '-') {
      take()
      return { t: 'neg', e: factor() }
    }
    if (peek() === '+') {
      take()
      return factor()
    }
    return primary()
  }
  const primary = (): Node => {
    const tok = take()
    if (tok === undefined) throw new FormulaError('Fórmula incompleta')
    if (/^\d/.test(tok)) return { t: 'num', v: Number(tok) }
    if (tok.startsWith('@')) return { t: 'ref', key: tok.slice(1) }
    if (tok === '(') {
      const node = expr()
      if (take() !== ')') throw new FormulaError('Falta fechar parênteses')
      return node
    }
    if (/^[a-z]+$/.test(tok)) {
      if (!(tok in FUNCTIONS)) throw new FormulaError(`Função desconhecida: ${tok}`)
      if (take() !== '(') throw new FormulaError(`Use ${tok}(…)`)
      const args: Node[] = []
      if (peek() !== ')') {
        args.push(expr())
        while (peek() === ',') {
          take()
          args.push(expr())
        }
      }
      if (take() !== ')') throw new FormulaError('Falta fechar parênteses')
      return { t: 'call', fn: tok, args }
    }
    throw new FormulaError(`Não esperava “${tok}”`)
  }

  const node = expr()
  if (i < list.length) throw new FormulaError(`Não esperava “${list[i]}”`)
  return node
}

/** Every `@key` a formula uses. */
export function formulaRefs(source: string): string[] {
  return [...new Set([...source.matchAll(/@([a-z][a-z0-9_]*)/g)].map((m) => m[1]!))]
}

/** Evaluates a parsed formula. Division by zero gives 0. */
export function evalNode(node: Node, resolve: (key: string) => number): number {
  switch (node.t) {
    case 'num':
      return node.v
    case 'ref':
      return resolve(node.key)
    case 'neg':
      return -evalNode(node.e, resolve)
    case 'bin': {
      const a = evalNode(node.a, resolve)
      const b = evalNode(node.b, resolve)
      if (node.op === '+') return a + b
      if (node.op === '-') return a - b
      if (node.op === '*') return a * b
      return b === 0 ? 0 : a / b
    }
    case 'call':
      return FUNCTIONS[node.fn]!(...node.args.map((a) => evalNode(a, resolve)))
  }
}

export function evaluateFormula(source: string, resolve: (key: string) => number): number {
  const value = evalNode(parseFormula(source), resolve)
  return Number.isFinite(value) ? value : 0
}

/**
 * Fills `{formula}` parts of a roll template with their values, giving a dice
 * expression: `1d20+{@des_mod+@prof}` → `1d20+5`. Signs are tidied (`+-2` → `-2`).
 */
export function renderRoll(template: string, resolve: (key: string) => number): string {
  const filled = template.replace(/\{([^{}]*)\}/g, (_, f: string) =>
    String(Math.trunc(evaluateFormula(f.trim(), resolve))),
  )
  return filled
    .replace(/\s+/g, '')
    .replace(/\+-/g, '-')
    .replace(/-\+/g, '-')
    .replace(/--/g, '+')
    .replace(/\+\+/g, '+')
    .replace(/[+-]0(?![\dd])/g, '')
}
