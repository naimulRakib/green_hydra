// House style for user-visible text: English only, no emoji, no em/en dashes, no " · ".
// Scans string literals, template text and JSX text (comments are ignored) in app/ and lib/.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOTS = ['app', 'lib']
// Translation input: these Bengali keys come from the database and are never shown.
const SKIP = new Set<string>([path.join('lib', 'risk', 'adviceEn.ts')])
const BAD: Array<[string, RegExp]> = [
  // The Taka sign ৳ (U+09F3) is a currency symbol and is allowed.
  ['Bengali', /[\u0980-\u09F2\u09F4-\u09FF]/],
  ['emoji', /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u],
  ['em/en dash', /[–—]/],
  ['middle dot separator', /(^|\s)·(\s|$)/],
]

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return files(p)
    return /\.(tsx?|mts)$/.test(e.name) ? [p] : []
  })
}

export function findViolations(file: string, src = fs.readFileSync(file, 'utf8')) {
  const out: string[] = []
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const visit = (n: ts.Node) => {
    let text: string | null = null
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isJsxText(n)) text = n.text
    else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) text = n.text
    if (text) for (const [name, re] of BAD) if (re.test(text)) {
      const { line } = sf.getLineAndCharacterOfPosition(n.getStart())
      out.push(`${file}:${line + 1} ${name}: ${text.trim().slice(0, 60)}`)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

describe('text style', () => {
  it('no Bengali, emoji, em/en dashes or " · " in user-visible strings', () => {
    const all = ROOTS.flatMap(files).filter((f) => !SKIP.has(f)).flatMap((f) => findViolations(f))
    if (all.length) console.log(`${all.length} violations\n` + all.slice(0, 40).join('\n'))
    expect(all).toEqual([])
  })
})
