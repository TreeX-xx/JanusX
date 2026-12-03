import { useLayoutEffect, useRef } from 'react'
import type { CustomOutfit, OutfitAction } from '@/stores/janus-outfits'

export function CustomJanusImage({ outfit, action = 'base', still = false }: {
  outfit: CustomOutfit
  action?: OutfitAction | 'base'
  still?: boolean
}) {
  const image = action === 'base' || still ? outfit.base : outfit.actions[action] ?? outfit.base
  const ref = useRef<HTMLPictureElement>(null)
  useLayoutEffect(() => {
    const picture = ref.current!
    const poster = URL.createObjectURL(image.poster)
    const src = still ? poster : URL.createObjectURL(image.blob)
    picture.querySelector('source')!.srcset = poster
    picture.querySelector('img')!.src = src
    return () => {
      URL.revokeObjectURL(poster)
      if (!still) URL.revokeObjectURL(src)
    }
  }, [image, still])
  return <picture ref={ref} data-janus-image={image === outfit.base ? 'base' : action}>
    <source media="(prefers-reduced-motion: reduce)" />
    <img className="janus-custom-image" alt="" draggable={false} />
  </picture>
}
