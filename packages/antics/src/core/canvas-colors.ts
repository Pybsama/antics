import { useEffect, useRef } from 'react'
import type { AnticCanvas } from './index'

const usesVar = (color: string) => /var\(/i.test(color)

/** Resolve a palette outside the draw loop, in the canvas's own theme. */
export function useCanvasColors({ ref, wake }: AnticCanvas, colors: string[], enabled: boolean) {
  const palette = useRef(colors)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !enabled) return
    if (!colors.some(usesVar)) {
      palette.current = colors
      return
    }

    // A temporary child inherits even variables set on the canvas itself.
    // Let CSS handle nested fallbacks and expressions such as rgb(var(--rgb)).
    const sample = canvas.ownerDocument.createElement('span')
    const resolve = () => {
      canvas.append(sample)
      const next = colors.map((color) => {
        if (!usesVar(color)) return color
        sample.style.color = color
        return getComputedStyle(sample).color
      })
      sample.remove()
      const prev = palette.current
      palette.current = next
      if (next.length !== prev.length || next.some((color, i) => color !== prev[i])) wake()
    }
    resolve()

    // Watch only the chain that supplies inherited colours, not whole subtrees.
    const observer = new MutationObserver(resolve)
    for (let el: Element | null = canvas; el; el = el.parentElement) {
      observer.observe(el, { attributeFilter: ['class', 'style', 'data-theme'] })
    }
    const scheme = matchMedia('(prefers-color-scheme: dark)')
    scheme.addEventListener('change', resolve)
    return () => {
      observer.disconnect()
      scheme.removeEventListener('change', resolve)
    }
  }, [ref, colors, enabled])
  return palette
}
