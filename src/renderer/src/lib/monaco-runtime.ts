import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.main'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import typescriptWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import { useThemeStore } from '@/stores/theme'

let configured = false
const syntaxGrammars = {
  typescript: () => import('monaco-editor/esm/vs/basic-languages/typescript/typescript.js'),
  javascript: () => import('monaco-editor/esm/vs/basic-languages/javascript/javascript.js'),
}

export function previewEditorLanguage(requested: string, lightweight: boolean): string {
  // The file classifier uses VS Code's React IDs. Standalone Monaco includes
  // JSX and TSX in its JavaScript and TypeScript language registrations.
  const language = requested === 'typescriptreact' ? 'typescript' : requested === 'javascriptreact' ? 'javascript' : requested
  return lightweight && (language === 'typescript' || language === 'javascript') ? 'janusx-syntax-' + language : language
}

function configureScriptLanguages(): void {
  for (const [language, load] of Object.entries(syntaxGrammars)) {
    const id = previewEditorLanguage(language, true)
    monaco.languages.register({ id })
    monaco.languages.onLanguage(id, async () => {
      const grammar = await load()
      monaco.languages.setLanguageConfiguration(id, grammar.conf)
      monaco.languages.setMonarchTokensProvider(id, grammar.language)
    })
  }
  // Change the language on the existing models so open diffs, edits and undo
  // history survive. The syntax-only IDs have no compiler-backed providers.
  useThemeStore.subscribe((state, previous) => {
    const lightweight = state.preferences.memorySaver
    if (lightweight === previous.preferences.memorySaver) return
    for (const model of monaco.editor.getModels()) {
      const current = model.getLanguageId()
      const language = current === 'janusx-syntax-typescript' ? 'typescript'
        : current === 'janusx-syntax-javascript' ? 'javascript' : current
      const next = previewEditorLanguage(language, lightweight)
      if (next !== current) monaco.editor.setModelLanguage(model, next)
    }
    // Monaco disposes the current language worker when its defaults change.
    // Do this after moving models so validation cannot immediately restart it.
    if (lightweight) {
      for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
        defaults.setCompilerOptions(defaults.getCompilerOptions())
      }
    }
  })
}

export function configureMonacoRuntime(): void {
  if (configured) return

  self.MonacoEnvironment = {
    getWorker(_workerId: string, label: string): Worker {
      if (label === 'json') return new jsonWorker()
      if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
      if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
      if (label === 'typescript' || label === 'javascript') return new typescriptWorker()
      return new editorWorker()
    },
  }
  // Note: previews keep file-local editing and find, without symbol navigation.
  // .agents/notes/workbench/files/file-editor-experience.md
  const { typescript, css, html, json } = monaco
  for (const defaults of [
    typescript.typescriptDefaults, typescript.javascriptDefaults,
    css.cssDefaults, css.scssDefaults, css.lessDefaults,
  ]) {
    defaults.setModeConfiguration({
      ...defaults.modeConfiguration,
      definitions: false,
      references: false,
      documentSymbols: false,
    })
  }
  for (const defaults of [html.htmlDefaults, json.jsonDefaults]) {
    defaults.setModeConfiguration({ ...defaults.modeConfiguration, documentSymbols: false })
  }
  configureScriptLanguages()
  loader.config({ monaco })
  configured = true
}

export function initializeMonacoRuntime() {
  configureMonacoRuntime()
  return loader.init()
}
