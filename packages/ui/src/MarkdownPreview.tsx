import { isValidElement, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { ScrollArea } from './ScrollArea.js'

type TextProps = { children?: ReactNode }
type CellProps = TextProps & { style?: CSSProperties }
const proseFont = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', 'PingFang SC', 'Microsoft YaHei', sans-serif"
const codeFont = "'Cascadia Code', 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace"
const prose = { color: 'var(--shell-text)', fontFamily: proseFont, fontSize: 13 }
const listStyle: CSSProperties = { ...prose, lineHeight: 1.7, margin: '0 0 10px', paddingLeft: 20 }
const cellStyle: CSSProperties = { border: '1px solid var(--control-border)', padding: '8px 12px', color: 'var(--shell-text)' }
export const markdownLinkStyle: CSSProperties = { color: 'var(--shell-accent-strong)', textDecoration: 'none', overflowWrap: 'break-word' }

const headingStyles = {
  h1: { fontSize: 22, lineHeight: 1.3, margin: '20px 0 12px', paddingBottom: 8, borderBottom: '1px solid var(--control-border)' },
  h2: { fontSize: 18, lineHeight: 1.35, margin: '18px 0 10px', paddingBottom: 6, borderBottom: '1px solid var(--shell-border)' },
  h3: { fontSize: 15, lineHeight: 1.35, margin: '16px 0 8px' },
  h4: { fontSize: 13, lineHeight: 1.4, margin: '14px 0 6px' },
  h5: { fontSize: 12, lineHeight: 1.4, margin: '12px 0 6px' },
  h6: { fontSize: 12, lineHeight: 1.4, margin: '12px 0 6px', fontWeight: 600, color: 'var(--shell-muted)' },
}

export function MarkdownHeading({ as: Tag, style, ...props }: HTMLAttributes<HTMLHeadingElement> & { as: keyof typeof headingStyles }) {
  return <Tag {...props} style={{
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    color: 'var(--shell-text)', fontWeight: 700, ...headingStyles[Tag], ...style,
  }} />
}

export function MarkdownCodeBlock({ children, action }: TextProps & { action?: ReactNode }) {
  const code = Array.isArray(children) ? children[0] : children
  const language = isValidElement<{ className?: string }>(code) && /language-([\w+-]+)/.exec(code.props.className ?? '')?.[1]
  return <div className="md-codeblock" style={{
    background: 'var(--shell-drawer)', border: '1px solid var(--control-border)',
    borderRadius: 8, marginBottom: 12, overflow: 'hidden',
  }}>
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
      padding: '6px 10px', borderBottom: '1px solid var(--shell-border)',
    }}>
      <span style={{ fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--shell-muted)', fontFamily: codeFont }}>
        {language || 'code'}
      </span>
      {action}
    </div>
    <ScrollArea as="pre" style={{
      margin: 0, padding: 12, maxHeight: 480, border: 0, borderRadius: 0,
      fontFamily: codeFont, fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre', overflowWrap: 'normal',
    }}>{children}</ScrollArea>
  </div>
}

/** Presentational Markdown elements. Each surface supplies its own link and asset handlers. */
export const markdownPreviewElements = {
  h1: ({ children }: TextProps) => <MarkdownHeading as="h1">{children}</MarkdownHeading>,
  h2: ({ children }: TextProps) => <MarkdownHeading as="h2">{children}</MarkdownHeading>,
  h3: ({ children }: TextProps) => <MarkdownHeading as="h3">{children}</MarkdownHeading>,
  h4: ({ children }: TextProps) => <MarkdownHeading as="h4">{children}</MarkdownHeading>,
  h5: ({ children }: TextProps) => <MarkdownHeading as="h5">{children}</MarkdownHeading>,
  h6: ({ children }: TextProps) => <MarkdownHeading as="h6">{children}</MarkdownHeading>,
  p: ({ children }: TextProps) => <p style={{ ...prose, lineHeight: 1.75, margin: '0 0 10px', overflowWrap: 'break-word' }}>{children}</p>,
  strong: ({ children }: TextProps) => <strong style={{ color: 'var(--shell-accent-strong)', fontWeight: 700 }}>{children}</strong>,
  em: ({ children }: TextProps) => <em style={{ color: 'var(--shell-accent-strong)', fontStyle: 'italic' }}>{children}</em>,
  mark: ({ children }: TextProps) => <mark style={{ background: 'transparent', color: 'var(--shell-accent-strong)', padding: 0 }}>{children}</mark>,
  del: ({ children }: TextProps) => <del style={{ color: 'var(--shell-muted)' }}>{children}</del>,
  code: ({ className, children }: TextProps & { className?: string }) => <code className={className} data-jx-markdown-code=""
    style={{ fontFamily: codeFont, fontSize: 12 }}>{children}</code>,
  pre: MarkdownCodeBlock,
  blockquote: ({ children }: TextProps) => <blockquote style={{ ...prose, borderLeft: '3px solid var(--shell-accent)', background: 'transparent',
    padding: '2px 0 2px 12px', color: 'var(--shell-muted)', margin: '0 0 12px', lineHeight: 1.7 }}>{children}</blockquote>,
  ul: ({ children }: TextProps) => <ul style={{ ...listStyle, listStyleType: 'disc' }}>{children}</ul>,
  ol: ({ children, start }: TextProps & { start?: number }) => <ol style={{ ...listStyle, listStyleType: 'decimal' }} start={start}>{children}</ol>,
  li: ({ children, className }: TextProps & { className?: string }) => <li className={className} style={{ marginBottom: 5, overflowWrap: 'break-word' }}>{children}</li>,
  hr: () => <hr style={{ border: 'none', borderTop: '1px solid var(--shell-border)', margin: '18px 0' }} />,
  input: ({ checked, disabled }: { checked?: boolean; disabled?: boolean }) => <input type="checkbox" checked={Boolean(checked)} readOnly disabled={disabled}
    style={{ accentColor: 'var(--shell-accent)', width: 13, height: 13, marginRight: 6, verticalAlign: -2 }} />,
  table: ({ children }: TextProps) => <ScrollArea axis="x" className="md-table-wrap" style={{ marginBottom: 14, border: '1px solid var(--control-border)', borderRadius: 8 }}>
    <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 480, fontSize: 12.5, fontFamily: proseFont }}>{children}</table>
  </ScrollArea>,
  tr: ({ children }: TextProps) => <tr className="md-tr">{children}</tr>,
  th: ({ children, style }: CellProps) => <th style={{
    ...cellStyle, background: 'var(--shell-hover)', fontWeight: 700, textAlign: style?.textAlign ?? 'left', whiteSpace: 'nowrap',
  }}>{children}</th>,
  td: ({ children, style }: CellProps) => <td style={{ ...cellStyle, lineHeight: 1.6, verticalAlign: 'top', textAlign: style?.textAlign }}>{children}</td>,
}
