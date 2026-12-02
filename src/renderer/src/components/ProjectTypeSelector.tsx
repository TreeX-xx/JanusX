/**
 * src/renderer/src/components/ProjectTypeSelector.tsx
 *
 * 项目类型选择器
 * 展示所有支持的项目类型，高亮检测结果
 */

import { Button, ScrollArea } from '@janusx/ui'
import type { ProjectType, ProjectTypeSchema } from '@/types/project'
import { Check } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import settings from './AppSettingsModal.module.css'
import styles from './ProjectTypeSelector.module.css'

interface ProjectTypeSelectorProps {
  schemas: ProjectTypeSchema[]
  selectedType: ProjectType
  detectedType?: ProjectType
  onChange: (type: ProjectType) => void
}

/**
 * 项目类型选择器 - 垂直列表
 * 每项显示：类型名 + 描述 + 自动/手选标记
 */
export function ProjectTypeSelector({
  schemas,
  selectedType,
  detectedType,
  onChange,
}: ProjectTypeSelectorProps) {
  const { t } = useI18n('editor')
  const sorted = [...schemas].sort((a, b) => a.displayName.localeCompare(b.displayName))

  return (
    <ScrollArea className={styles.selector}>
      {sorted.map(schema => {
        const isSelected = selectedType === schema.type
        const isDetected = detectedType === schema.type
        const isAutoSelected = isSelected && isDetected

        return (
          <Button variant="plain" aria-pressed={isSelected}
            key={schema.type}
            className={`${settings.tabButton} ${isSelected ? settings.tabButtonActive : ''}`}
            onClick={() => onChange(schema.type)}
            title={schema.description}
          >
            <div className={styles.typeContent}>
              <div className={styles.typeName}>
                {schema.displayName}
                {isAutoSelected && <span className={styles.autoBadge}>{t('editor:project.autoDetected')}</span>}
              </div>
              <div className={styles.typeDesc}>{schema.description}</div>
            </div>

            {isSelected && <Check className={styles.checkmark} size={12} aria-hidden="true" />}
          </Button>
        )
      })}
    </ScrollArea>
  )
}

export default ProjectTypeSelector
