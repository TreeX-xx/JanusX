// Note: .agents/notes/workbench/appearance/settings-layout.md
import { globSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('..', import.meta.url))
const replacements = { button: 'Button', input: 'Input / SettingsCheckbox', select: 'Select', textarea: 'Textarea' }
// Keep native pickers, sliders and radio groups with their platform keyboard behavior.
const nativeInputTypes = new Set(['hidden', 'file', 'range', 'color', 'date', 'datetime-local', 'month', 'week', 'time', 'radio', 'image'])

export function findRawControls(path, source) {
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX)
  const result = []
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree)
      if (Object.hasOwn(replacements, tag)) {
        const attr = node.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(tree) === 'type')
        const value = attr?.initializer
        const literal = value && ts.isJsxExpression(value) ? value.expression : value
        if (!(tag === 'input' && literal && ts.isStringLiteralLike(literal) && nativeInputTypes.has(literal.text))) {
          result.push({ tag, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1 })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return result
}

export function readUiControls() {
  const patterns = ['src/renderer/**/*.{jsx,tsx}', 'plugins/**/*.{jsx,tsx}']
  const exclude = ['**/node_modules/**', '**/dist/**', '**/vendor/**', '**/artifacts/**']
  const files = globSync(patterns, { cwd: root, exclude }).map(file => file.split(sep).join('/')).sort()
  return Object.fromEntries(files.map(file => [file, findRawControls(file, readFileSync(resolve(root, file), 'utf8'))]))
}

export function checkUiControls(files, baseline) {
  const errors = []
  for (const file of new Set([...Object.keys(files), ...Object.keys(baseline)])) {
    const counts = {}
    for (const { tag, line } of files[file] ?? []) {
      counts[tag] = (counts[tag] ?? 0) + 1
      if (counts[tag] > (baseline[file]?.[tag] ?? 0)) {
        errors.push(`${file}:${line} <${tag}> exceeds the existing count. Use ${replacements[tag]} from @janusx/ui.`)
      }
    }
    for (const [tag, limit] of Object.entries(baseline[file] ?? {})) {
      if ((counts[tag] ?? 0) < limit) errors.push(`${file}: lower the legacy <${tag}> count to ${counts[tag] ?? 0} in ui-controls-baseline.json.`)
    }
  }
  return errors
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = readUiControls()
  const baseline = JSON.parse(readFileSync(new URL('./ui-controls-baseline.json', import.meta.url), 'utf8'))
  const errors = checkUiControls(files, baseline)
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1 }
  else console.log(`UI controls verified across ${Object.keys(files).length} renderer and plugin source files.`)
}
