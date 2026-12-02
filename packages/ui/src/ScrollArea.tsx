import { createElement, forwardRef, useEffect, useRef, useState, type ComponentPropsWithoutRef, type HTMLAttributes, type ReactElement, type ReactNode, type RefAttributes } from 'react'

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

function monacoScrollbarOptions(size?: number) {
  return {
    vertical: 'visible', horizontal: 'visible', useShadows: false,
    verticalScrollbarSize: size, horizontalScrollbarSize: size,
  } as const
}

/** Monaco handles virtual scrolling and requires the theme's resolved width in pixels. */
export function MonacoScrollArea({ children, ...props }: Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  children: (scrollbar: ReturnType<typeof monacoScrollbarOptions>) => ReactNode
}) {
  const measureRef = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState<number>()
  useEffect(() => {
    const measure = measureRef.current
    if (!measure) return
    const observer = new ResizeObserver(() => setSize(measure.offsetWidth || undefined))
    observer.observe(measure)
    return () => observer.disconnect()
  }, [])
  return <div {...props} data-jx-scrollbar="monaco">
    <span ref={measureRef} data-jx-scrollbar-measure="" aria-hidden="true" />
    {children(monacoScrollbarOptions(size))}
  </div>
}
