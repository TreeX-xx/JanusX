import { createElement, forwardRef, type ComponentPropsWithoutRef, type HTMLAttributes, type ReactElement, type RefAttributes } from 'react'

type ScrollElement = 'div' | 'main' | 'nav' | 'section' | 'aside' | 'article' | 'header' | 'pre' | 'code' | 'p' | 'ul' | 'ol' | 'form' | 'details' | 'dialog'

interface ScrollOptions {
  /** Use layout when media queries or different display modes select the scroll owner. */
  axis?: 'both' | 'x' | 'y' | 'layout'
  scrollbar?: 'default' | 'hidden' | 'custom'
}
export type ScrollAreaProps<Tag extends ScrollElement = 'div'> = ComponentPropsWithoutRef<Tag> & ScrollOptions & { as?: Tag }

/** The element itself owns scrolling, keyboard focus, events and the forwarded ref. */
export const ScrollArea = forwardRef<HTMLElement, HTMLAttributes<HTMLElement> & ScrollOptions & { as?: ScrollElement }>(function ScrollArea(
  { as = 'div', axis = 'both', scrollbar = 'default', ...props }, ref,
) {
  return createElement(as, {
    ...props, ref, 'data-jx-scroll-area': axis,
    'data-jx-scrollbar': scrollbar === 'default' ? undefined : scrollbar,
  })
}) as <Tag extends ScrollElement = 'div'>(props: ScrollAreaProps<Tag> & RefAttributes<HTMLElementTagNameMap[Tag]>) => ReactElement | null
