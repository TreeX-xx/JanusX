declare module '*.svg' {
  const src: string
  export default src
}

declare module '*.png' {
  const src: string
  export default src
}

declare module '*.module.css' {
  const classes: { readonly [key: string]: string }
  export default classes
}

declare module '*?worker' {
  const WorkerConstructor: new () => Worker
  export default WorkerConstructor
}

declare module 'monaco-editor/esm/vs/basic-languages/typescript/typescript.js' {
  import type { languages } from 'monaco-editor'
  export const conf: languages.LanguageConfiguration
  export const language: languages.IMonarchLanguage
}

declare module 'monaco-editor/esm/vs/basic-languages/javascript/javascript.js' {
  export { conf, language } from 'monaco-editor/esm/vs/basic-languages/typescript/typescript.js'
}
