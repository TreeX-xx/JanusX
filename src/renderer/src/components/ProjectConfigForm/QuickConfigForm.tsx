/**
 * src/renderer/src/components/ProjectConfigForm/QuickConfigForm.tsx
 *
 * 快速配置表单
 * 根据 Schema 动态生成表单字段
 * 支持：text, number, select, array, object
 */

import { Button, Input } from '@janusx/ui'
import { useCallback, useId, useMemo, useState } from 'react'
import type { LaunchConfig, ProjectTypeSchema, SchemaField } from '@/types/project'
import { useI18n } from '@/i18n/useI18n'
import styles from './QuickConfigForm.module.css'
import { Select } from '../ui/Select'

interface QuickConfigFormProps {
  config: LaunchConfig | null
  schema: ProjectTypeSchema | null
  onChange: (updates: Partial<LaunchConfig>) => void
}

/**
 * 动态配置表单
 * 根据项目类型的 Schema 自动生成表单
 * 只显示关键配置字段
 */
export function QuickConfigForm({ config, schema, onChange }: QuickConfigFormProps) {
  const { t } = useI18n('editor')
  const [selectedConfigIndex, setSelectedConfigIndex] = useState(0)

  const currentConfiguration = useMemo(() => {
    if (!config || config.configurations.length === 0) return null
    return config.configurations[selectedConfigIndex]
  }, [config, selectedConfigIndex])

  const handleFieldChange = useCallback(
    (fieldName: string, value: any) => {
      if (!config || !currentConfiguration) return

      const updatedConfigs = config.configurations.map((cfg, idx) => {
        if (idx === selectedConfigIndex) {
          return {
            ...cfg,
            [fieldName]: value,
          }
        }
        return cfg
      })

      onChange({
        ...config,
        configurations: updatedConfigs,
      })
    },
    [config, currentConfiguration, selectedConfigIndex, onChange]
  )

  if (!config || !schema || !currentConfiguration) {
    return <div className={styles.empty}>{t('editor:config.noConfig')}</div>
  }

  return (
    <div className={styles.form}>
      {/* 配置选择卡片 */}
      <div className={styles.configSelector}>
        {config.configurations.map((cfg, idx) => (
          <Button
            key={idx}
            variant="tab" aria-pressed={idx === selectedConfigIndex}
            onClick={() => setSelectedConfigIndex(idx)}
          >
            {cfg.name}
          </Button>
        ))}
      </div>

      {/* 表单字段 */}
      <div className={styles.fieldList}>
        {schema.fields
          .filter(field => !field.required || currentConfiguration[field.name as keyof typeof currentConfiguration])
          .map(field => (
            <FormField
              key={field.name}
              field={field}
              value={currentConfiguration[field.name as keyof typeof currentConfiguration]}
              onChange={(value) => handleFieldChange(field.name, value)}
            />
          ))}
      </div>

      {/* 提示文本 */}
      <div className={styles.hint}>
        <p>{t('editor:config.formHint')}</p>
      </div>
    </div>
  )
}

/**
 * 单个表单字段组件
 * 根据字段类型渲染不同的输入控件
 */
interface FormFieldProps {
  field: SchemaField
  value: any
  onChange: (value: any) => void
}

function FormField({ field, value, onChange }: FormFieldProps) {
  const fieldId = useId()
  const currentValue = value !== undefined ? value : field.defaultValue ?? ''

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={fieldId}>
        {field.label}
        {field.required && <span className={styles.required}>*</span>}
      </label>

      {field.type === 'text' && (
        <Input
          type="text"
          id={fieldId}
          value={currentValue}
          onChange={e => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={styles.input}
        />
      )}

      {field.type === 'number' && (
        <Input
          type="number"
          id={fieldId}
          value={currentValue}
          onChange={e => onChange(parseInt(e.target.value))}
          className={styles.input}
        />
      )}

      {field.type === 'select' && (
        <Select
          ariaLabel={field.label}
          value={currentValue}
          onChange={onChange}
          options={(field.options ?? []).map((opt) => ({
            value: opt.value,
            label: opt.label
          }))}
        />
      )}

      {field.type === 'array' && (
        <ArrayEditor
          value={Array.isArray(currentValue) ? currentValue : []}
          onChange={onChange}
        />
      )}

      {field.type === 'object' && (
        <ObjectEditor value={currentValue || {}} onChange={onChange} />
      )}

      {field.description && <p className={styles.description}>{field.description}</p>}
    </div>
  )
}

/**
 * 数组编辑器
 * 编辑数组类型的配置字段
 */
interface ArrayEditorProps {
  value: string[]
  onChange: (value: string[]) => void
}

function ArrayEditor({ value, onChange }: ArrayEditorProps) {
  const { t } = useI18n('editor')
  const handleAddItem = () => {
    onChange([...value, ''])
  }

  const handleRemoveItem = (index: number) => {
    onChange(value.filter((_, i) => i !== index))
  }

  const handleUpdateItem = (index: number, newValue: string) => {
    const updated = [...value]
    updated[index] = newValue
    onChange(updated)
  }

  return (
    <div className={styles.arrayEditor}>
      {value.map((item, idx) => (
        <div key={idx} className={styles.arrayItem}>
          <Input
            type="text"
            value={item}
            onChange={e => handleUpdateItem(idx, e.target.value)}
            className={styles.input}
            placeholder={t('editor:config.itemPlaceholder', { index: idx + 1 })}
          />
          <Button
            onClick={() => handleRemoveItem(idx)}
            size="icon"
            title={t('editor:config.deleteItemTitle')}
          >
            −
          </Button>
        </div>
      ))}
      <Button onClick={handleAddItem} className={styles.addBtn}>
        {t('editor:config.addItem')}
      </Button>
    </div>
  )
}

/**
 * 对象编辑器
 * 编辑环境变量等对象类型字段
 */
interface ObjectEditorProps {
  value: Record<string, string>
  onChange: (value: Record<string, string>) => void
}

function ObjectEditor({ value, onChange }: ObjectEditorProps) {
  const { t } = useI18n('editor')
  const entries = Object.entries(value || {})

  const handleAddEntry = () => {
    onChange({
      ...value,
      '': '',
    })
  }

  const handleUpdateKey = (oldKey: string, newKey: string) => {
    const { [oldKey]: removed, ...rest } = value
    onChange({
      ...rest,
      [newKey]: removed,
    })
  }

  const handleUpdateValue = (key: string, newValue: string) => {
    onChange({
      ...value,
      [key]: newValue,
    })
  }

  const handleRemoveEntry = (key: string) => {
    const { [key]: _removed, ...rest } = value
    onChange(rest)
  }

  return (
    <div className={styles.objectEditor}>
      {entries.map(([key, val]) => (
        <div key={key} className={styles.objectEntry}>
          <Input
            type="text"
            value={key}
            onChange={e => handleUpdateKey(key, e.target.value)}
            placeholder={t('editor:config.variableNamePlaceholder')}
            className={styles.input}
          />
          <span aria-hidden="true">=</span>
          <Input
            type="text"
            value={val}
            onChange={e => handleUpdateValue(key, e.target.value)}
            placeholder={t('editor:config.valuePlaceholder')}
            className={styles.input}
          />
          <Button
            onClick={() => handleRemoveEntry(key)}
            size="icon"
            title={t('editor:config.deleteItemTitle')}
          >
            −
          </Button>
        </div>
      ))}
      <Button onClick={handleAddEntry} className={styles.addBtn}>
        {t('editor:config.addVariable')}
      </Button>
    </div>
  )
}

export default QuickConfigForm
