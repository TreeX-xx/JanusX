// Note: .agents/notes/workbench/appearance/settings-layout.md — one UI implementation for host and plugins.
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type FieldsetHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type LabelHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import './styles.css'
import { ScrollArea } from './ScrollArea.js'
export { ScrollArea, MonacoScrollArea, type ScrollAreaProps } from './ScrollArea.js'
export { MarkdownHeading, MarkdownCodeBlock, markdownLinkStyle, markdownPreviewElements } from './MarkdownPreview.js'
export { Select, type SelectProps, type SelectOption } from './Select.js'
export { settingsStyles } from './settings-styles.js'

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'secondary' | 'primary' | 'ghost' | 'danger' | 'plain' | 'tab'
  size?: 'default' | 'small' | 'icon'
}>(function Button({ variant = 'secondary', size = 'default', type = 'button', ...props }, ref) {
  return <button {...props} ref={ref} type={type} data-jx-control="button" data-jx-variant={variant} data-jx-size={size} />
})
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(props, ref) {
  return <input {...props} ref={ref} data-jx-control="input" />
})
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(props, ref) {
  return <textarea {...props} ref={ref} data-jx-control="textarea" />
})
export const SettingsCheckbox = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(function SettingsCheckbox(props, ref) {
  return <input {...props} ref={ref} type="checkbox" data-jx-control="checkbox" />
})

export function SettingsSurface({ as: Tag = 'div', scrollable, layout, ...props }: HTMLAttributes<HTMLElement> & { as?: 'div' | 'main' | 'section', scrollable?: boolean, layout?: 'form' | 'wide' }) {
  if (scrollable) return <ScrollArea as={Tag} {...props} data-jx-surface="settings" data-jx-settings-layout={layout} data-jx-settings-scroll="" />
  return <Tag {...props} data-jx-surface="settings" data-jx-settings-layout={layout} />
}
export function SettingsLoading({ label }: { label: string }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300)
    return () => clearTimeout(timer)
  }, [])
  return <div data-jx-settings-loading="" role="status">{visible ? label : null}</div>
}
export function SettingsGroup(props: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} data-jx-settings-group="" />
}
export function SettingsSection({ heading, children, ...props }: HTMLAttributes<HTMLElement> & { heading?: string }) {
  return <section aria-label={heading} {...props} data-jx-section="">
    {heading === undefined ? children : <><h3>{heading}</h3><SettingsGroup>{children}</SettingsGroup></>}
  </section>
}
export function SettingsFieldset(props: FieldsetHTMLAttributes<HTMLFieldSetElement>) {
  return <fieldset {...props} data-jx-section="" />
}
export function SettingsRow({ stacked, ...props }: HTMLAttributes<HTMLDivElement> & { stacked?: boolean }) {
  return <div {...props} data-jx-row={stacked ? 'stacked' : ''} />
}
export function SettingsLabel(props: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label {...props} data-jx-row="" />
}
export function SettingsFooter({ sticky = true, ...props }: HTMLAttributes<HTMLDivElement> & { sticky?: boolean }) {
  return <div {...props} data-jx-footer={sticky ? 'sticky' : 'inline'} />
}
export function InputGroup({ as: Tag = 'div', ...props }: HTMLAttributes<HTMLElement> & { as?: 'div' | 'label' }) {
  return <Tag {...props} data-jx-group="" />
}
