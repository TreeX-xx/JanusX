// Note: .agents/notes/plugins/design/ideas/design-style-catalog.md
import type { DesignScope } from '../ipc/design'

/** Stable publisher/style ID and the exact revision the user previewed. */
export interface DesignStyleRef {
  readonly id: string
  readonly version: string
}

/** Display text is localized by the catalog. Asset URLs are resolved by its provider. */
export interface DesignStyleSummary extends DesignStyleRef {
  readonly name: string
  readonly category: string
  readonly tagline: string
  readonly appearance?: 'light' | 'dark'
  readonly coverUrl?: string
}

export interface DesignStyleDetail extends DesignStyleSummary {
  readonly description: string
  readonly demoUrl?: string
}

export interface DesignStyleCatalog {
  list(locale: string): Promise<readonly DesignStyleSummary[]>
  /** A missing revision returns null, allowing the gallery to refresh its list. */
  getDetail(style: DesignStyleRef, locale: string): Promise<DesignStyleDetail | null>
}

/** Explicit creation returns a worktree-relative component path, or null on cancellation. */
export interface DesignStyleCreator {
  createFromStyle(scope: DesignScope, name: string, style: DesignStyleRef): Promise<string | null>
}
