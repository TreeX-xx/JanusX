import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { Button } from '@janusx/ui'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import styles from './SuperAgentWorkspace.module.css'

type ToolProps = ButtonHTMLAttributes<HTMLButtonElement> & { label: string }

export const SuperAgentToolButton = forwardRef<HTMLButtonElement, ToolProps>(
  function SuperAgentToolButton({ label, className, ...props }, ref) {
    return <ThemedTooltip label={label} placement="bottom">
      <Button variant="plain" ref={ref} aria-label={label}
        className={className ? `${styles.tool} ${className}` : styles.tool} {...props} />
    </ThemedTooltip>
  },
)
