import styles from './BranchIcon.module.css'

// Note: .agents/notes/workbench/terminal-sidebar-states.md
export function BranchIcon() {
  return (
    <svg className={styles.icon} width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M6 3.5v12" />
      <circle cx="6" cy="18" r="2.5" />
      <g className={styles.fork}>
        <path d="M8.5 18c4.8 0 8.5-3 8.5-7.75" />
        <circle cx="17" cy="7.75" r="2.5" />
      </g>
    </svg>
  )
}
