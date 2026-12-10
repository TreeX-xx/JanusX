# JanusX UI

Shared React controls and settings layout for the desktop and independently built plugins. Import from `@janusx/ui`; CSS is loaded by the package. The host and official plugins consume the same package, not copies of its source or styles.

```tsx
import { Button, Input, Select, SettingsCheckbox, SettingsSurface, SettingsSection, SettingsRow, settingsStyles } from '@janusx/ui'

<SettingsSurface layout="form" className={settingsStyles.panel}>
  <SettingsSection heading="Connection">
    <SettingsRow>
      <label htmlFor="endpoint">Endpoint</label>
      <Input id="endpoint" value={endpoint} onChange={event => setEndpoint(event.target.value)} />
    </SettingsRow>
    <div className={settingsStyles.actions}><Button variant="primary" onClick={save}>Save</Button></div>
  </SettingsSection>
</SettingsSurface>
```

Use the shared controls in desktop feature panels, dialogs, sidebars and plugin views. For structural actions use `Button variant="plain"`; use native inputs for file, date, color and range selection. Run `npm run ui:check:controls` to check JSX across the renderer and plugin sources. When replacing a legacy raw control, reduce its count in `scripts/ui-controls-baseline.json`.

All settings pages start at the same edge as the page title. Use `layout="form"` for a reading column up to 736 px and `layout="wide"` for charts and directories that can use the full 1024 px column. A section with a `heading` places a thin rule below its title and between adjacent rows. Row labels align with the title on the page background. Place `SettingsGroup` inside an existing fieldset or below a custom section header to preserve its label, actions and disabled behavior.

In a plugin settings view, put `<SettingsSurface scrollable>` on a full-width scroll container and place the form inside it. The desktop applies the page margins to that container. A plain HTML page can use a full-height `<div data-jx-settings-scroll="viewport">` around `<main data-jx-settings-layout="form">`. Standalone previews can import `@janusx/ui/settings-page.css` for the same layout.

For a new in-repository plugin settings entry, call `mountSettingsPage(YourSettings)` from `plugins/shared/settings-page.tsx` with a `#root` element in the entry HTML. The page receives `api` and `zh` props. Pass `'wide'` as the second argument for a directory or chart. Register the view in `tests/e2e/island-harness/settings-plugins.tsx` with its real component and SDK responses. Run `npm run ui:check:surfaces` to check the built-in settings navigation and manifest-declared plugin settings views at desktop and narrow widths, alongside workspace split panes and keyboard interactions.

Render `<SettingsLoading label={loadingLabel} />` in the settings body while the page or its initial data loads. It fills the available body and announces the localized label in the center after 300 ms. Render errors and retry actions separately.

Controls inherit the semantic palette, including `--shell-canvas`, `--shell-text`, `--shell-muted`, `--shell-hover`, `--shell-border-soft`, `--control-border`, `--popover-background`, and `--popover-shadow`, from the app theme. Independent plugins import `@janusx/plugin-sdk/theme.css` before mounting controls and apply the host theme context; controls do not embed a separate dark fallback palette. Actions and selected controls use neutral foreground/background contrast. Error and success text retain semantic colors. Custom page CSS should only set sizing and placement; use `variant` and `size` for button appearance. Use `tab` for tab lists and reserve `plain` for structural buttons such as navigation or expandable list rows.

`SettingsCheckbox` keeps native checkbox semantics, supports `role="switch"`, labels, disabled fieldsets and keyboard interaction. `Select` keeps focus on its trigger, supports arrows/Home/End/Enter/Space/Escape, skips disabled options, and positions its portal inside the viewport. Callers supply translated labels and `emptyLabel`. `SettingsSection`, `SettingsFieldset`, `SettingsRow`, `SettingsLabel`, and `SettingsFooter` share spacing, separators and alignment. Use `stacked` for complex full-width row content.

Use `<ScrollArea>` from `@janusx/ui` for scrollable content. Its root is the native scroll owner and receives the ref, events and ARIA attributes. Both axes scroll on overflow by default. Set `axis="x"` or `axis="y"` to restrict scrolling. Use `axis="layout"` when a media query or the current view chooses which element scrolls. Keep the original semantic element, such as `as="pre"` for code output or `as="dialog"` for a native modal. Use `as="nav"` for navigation and `<SettingsSurface scrollable>` for a settings page. This marks the scroll owner for the desktop's plugin settings stylesheet. Existing native scroll containers, including textareas, inherit the same scrollbar automatically.

For a Monaco editor, use `<MonacoScrollArea>{scrollbar => <Editor options={{ scrollbar }} />}</MonacoScrollArea>`. The adapter supplies the same options to a DiffEditor and tracks the resolved theme dimensions.

For a tab strip that scrolls without a visible thumb, pass `scrollbar="hidden"`. A component can override the inherited `--jx-scrollbar-size`, `--jx-scrollbar-inset` and the track, thumb, engaged, hover and active colors with its own CSS variables. Pass `scrollbar="custom"` only when a subtree draws its own scroll controls.

Run `npm run build:ui` in the repository before building the desktop. Blueprint pins the public archive at `vendor/janusx-ui-0.1.0.tgz`; CPA uses the local package during development and packs it for its independent build check. Both bundle the package with their UI and can build outside the host checkout. After changing the package, rebuild and refresh the Blueprint archive and dependency locks; its independent build check verifies the pinned bytes.
