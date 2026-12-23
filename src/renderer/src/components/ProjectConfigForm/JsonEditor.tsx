import { useI18n } from '@/i18n/useI18n'
import { CodeEditor } from '../viewers/CodeEditor'
import styles from './JsonEditor.module.css'

interface JsonEditorProps {
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
}

export function JsonEditor({ value, onChange, readOnly = false }: JsonEditorProps) {
  const { t } = useI18n('editor')
  return <div className={styles.container}>
    <div className={styles.editor}>
      <CodeEditor configEditor language="json" content={value} onChange={onChange} readOnly={readOnly} />
    </div>
    <div className={styles.hint}>{t('editor:config.jsonHint')}</div>
  </div>
}

export default JsonEditor
