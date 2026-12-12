import { Select, type SelectProps } from '@janusx/ui'
import styles from './DesignPanel.module.css'

type DesignSelectProps = Pick<SelectProps, 'value' | 'options' | 'onChange' | 'disabled'> & { label: string }

export function DesignSelect({ label, options, value, onChange, disabled }: DesignSelectProps) {
  return <label className={styles.field}>
    {label}
    <Select role="combobox" ariaLabel={label} className={styles.choice} dropdownClassName={styles.choices}
      options={options} value={value} onChange={onChange} disabled={disabled}
      prefix={options.find(option => option.value === value)?.icon} showValueTitle />
  </label>
}
