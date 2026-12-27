import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, TAU, clamp, prefersReducedMotion, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { useCanvasColors } from '../../core/canvas-colors'
import { makeRope, stepRope, type Rope } from './rope'

export interface NavbarStringLightsProps extends AnticProps {
  /** The element the strand hangs from, usually a navbar or header. */
  children: ReactNode
  /** Bulb colours, repeated along the strand. */
  colors?: string[]
  /** Wire and socket colour. Default a grey-green that reads on dark and light pages. */
  wire?: string
  /** How far each swag droops, in px. Default 24. */
  sag?: number
  /** Rough width of one swag between two nails, in px. Default 150. */
  swag?: number
  /** Scale of the bulbs, 0.5 to 2. Default 1. */
  bulb?: number
  className?: string
  style?: CSSProperties
}

const COLORS = ['#ff5f57', '#ffc94a', '#56d68b', '#4fa8ff', '#d98bff']
const SIDE = 14 // canvas reach left and right of the element
const INSET = 8 // first and last nail sit this far in from the corners
const SEG = 10 // links per swag; a bulb hangs from every other joint
const MAX_SWAGS = 12
const BULB = 11 // from the wire to the middle of the glass
const REACH = 26 // how close the cursor must pass to brush the strand
const STEP = 1 / 120

/**
 * A drooping strand of fairy lights hangs from the bottom edge of whatever
 * you wrap. Brush it with the cursor and it sways; click a bulb to unscrew it
 * and the whole strand flickers until you screw it back in.
 */
export function NavbarStringLights({
  children,
  colors = COLORS,
  wire: wireColor = '#5c6b63',
  sag = 24,
  swag = 150,
  bulb = 1,
  className,
  style,
  ...schedule
}: NavbarStringLightsProps) {
  const enabled = useEnabled(schedule)
  const z = clamp(bulb, 0.5, 2)
  const drop = sag + 16 + 22 * z // canvas reach below the element
  const s = useRef({
    rope: null as Rope | null,
    sig: 0,
    out: new Uint8Array(0), // 1 = this bulb is unscrewed
    off: new Float32Array(0), // eased copy of `out`
    outs: 0,
    acc: 0,
    calm: 0,
    qx: -1e4, // pointer at the last frame
    qy: 0,
  }).current

  const draw = ({ ctx, canvas, w, h, dt, t, pointer, reduced }: Frame) => {
    const wire = palette.current[colors.length]
    const span = w - (SIDE + INSET) * 2
    ctx.clearRect(0, 0, w, h)
    if (span < 40) return false

    const sig = span + sag * 1e4 + swag * 1e7
    if (!s.rope || s.sig !== sig) {
      // Lay the strand out as a shallow curve and let it drop into place.
      const swags = clamp(Math.round(span / swag), 1, MAX_SWAGS)
      const width = span / swags
      const n = swags * SEG + 1
      const rope = makeRope(n, (width * (1 + (8 / 3) * (sag / width) ** 2)) / SEG)
      for (let i = 0; i < n; i++) {
        const f = (i % SEG) / SEG
        rope.pin[i] = f ? 0 : 1
        rope.x[i] = rope.px[i] = SIDE + INSET + (i / SEG) * width
        rope.y[i] = rope.py[i] = 4 * sag * (reduced ? 1 : 0.3) * f * (1 - f)
      }
      s.rope = rope
      s.sig = sig
      s.out = new Uint8Array(n)
      s.off = new Float32Array(n)
      s.outs = s.acc = s.calm = 0
    }
    const { n, x, y, pin } = s.rope
    const top = h - drop // the element's bottom edge; rope y is measured from here
    const px = pointer.x
    const py = pointer.y - top
    let live = false

    if (!reduced) {
      // The cursor drags nearby joints along with it for a moment.
      const bx = clamp(pointer.vx, -1200, 1200) * dt * 0.4
      const by = clamp(pointer.vy, -1200, 1200) * dt * 0.4
      if (dt > 0) {
        for (let i = 0; i < n; i++) {
          const d = pathDist(s.qx, s.qy, px, py, x[i], y[i] + 8)
          if (d < REACH && !pin[i]) {
            if (Math.abs(bx) + Math.abs(by) > 0.01) s.calm = 0
            x[i] += bx * (1 - d / REACH)
            y[i] += by * (1 - d / REACH)
          }
        }
      }
      s.qx = px
      s.qy = py
      let moved = 0
      s.acc = Math.min(s.acc + Math.max(dt, 0), 0.05)
      while (s.acc >= STEP) {
        s.acc -= STEP
        moved = Math.max(moved, stepRope(s.rope, STEP, 1500, 0.9))
      }
      // A swinging strand stops for an instant at the top of each swing, so
      // only call it settled after it has been still for a while.
      s.calm = moved > 0.015 ? 0 : s.calm + 1
      live = s.calm < 30 || s.outs > 0
    }

    ctx.save()
    ctx.translate(0, top)

    /* wire: a smooth curve through the joints, with a corner at each nail */
    ctx.beginPath()
    ctx.moveTo(x[0], y[0])
    for (let i = 1; i < n - 1; i++) {
      if (pin[i]) ctx.lineTo(x[i], y[i])
      else ctx.quadraticCurveTo(x[i], y[i], (x[i] + x[i + 1]) / 2, (y[i] + y[i + 1]) / 2)
    }
    ctx.lineTo(x[n - 1], y[n - 1])
    ctx.strokeStyle = ctx.fillStyle = wire
    ctx.lineWidth = 1.5
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.stroke()
    for (let i = 0; i < n; i += SEG) {
      ctx.beginPath()
      ctx.arc(x[i], y[i], 2.2, 0, TAU)
      ctx.fill()
    }

    /* bulbs */
    const glow = (canvas.width / w) * 9
    const flicker = s.outs > 0 && !reduced
    // now and then the whole strand browns out together
    const dip = Math.sin(t * 2.9) + Math.sin(t * 6.7) > 1.25 ? 0.15 : 1
    for (let i = 1; i < n; i += 2) {
      const want = s.out[i]
      const off = reduced ? want : s.off[i] + clamp(want - s.off[i], -dt * 7, dt * 7)
      s.off[i] = off
      if (off !== want) live = true
      const lit =
        (flicker
          ? clamp(0.62 + 0.5 * Math.sin(t * 37 + i * 1.9) * Math.sin(t * 8.3 + i * 0.6), 0.1, 1) * dip
          : s.outs
            ? 0.5
            : 1) *
        (1 - off)
      const color = palette.current[((i - 1) / 2) % colors.length]
      const near = Math.hypot(x[i] - px, y[i] + BULB * z - py) < 12 * z ? 1.16 : 1

      ctx.save()
      ctx.translate(x[i], y[i])
      // hang square to the wire; a loosened bulb tilts and slips down a little
      ctx.rotate(Math.atan2(y[i + 1] - y[i - 1], x[i + 1] - x[i - 1]) + off * 0.45)
      ctx.scale(near * z, near * z)
      ctx.fillStyle = wire
      ctx.fillRect(-2.5, -1, 5, 6)
      ctx.translate(0, off * 3.5)
      ctx.globalAlpha = 0.3 + 0.7 * lit
      ctx.shadowColor = ctx.fillStyle = color
      ctx.shadowBlur = glow * lit
      ctx.beginPath()
      ctx.ellipse(0, BULB, 4.5, 6.5, 0, 0, TAU)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.globalAlpha = 0.12 + 0.5 * lit
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.ellipse(-1.5, BULB - 1.5, 1.1, 2.3, 0.2, 0, TAU)
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
    return live
  }

  const canvas = useAnticCanvas(draw, enabled)
  const strandColors = useMemo(() => [...colors, wireColor], [colors, wireColor])
  const palette = useCanvasColors(canvas, strandColors, enabled)
  const { ref, wake } = canvas

  // Canvases are click-through, so listen on the window and hit-test the bulbs.
  useEffect(() => {
    if (!enabled) return
    const hit = (p: { clientX: number; clientY: number }, over: EventTarget | null) => {
      const c = ref.current
      const r = s.rope
      // a link or button under the strand keeps its click to itself
      if (!c || !r || (over as Element | null)?.closest?.('a,button,input,select,textarea,label,summary,[role=button],[contenteditable]')) return 0
      const box = c.getBoundingClientRect()
      const px = p.clientX - box.left
      const py = p.clientY - box.top - (box.height - drop)
      for (let i = 1; i < r.n; i += 2) if (Math.hypot(r.x[i] - px, r.y[i] + BULB * z - py) < 12 * z) return i
      return 0
    }
    const press = (e: PointerEvent) => {
      const i = e.button ? 0 : hit(e, e.target)
      if (!i || !s.rope) return
      s.outs += s.out[i] ? -1 : 1
      s.out[i] ^= 1
      if (!prefersReducedMotion()) s.rope.y[i] += 4 // the twist tugs the wire
      s.calm = 0
      wake()
    }
    // Keep a press on a bulb from selecting text or scrolling the page.
    const guard = (e: MouseEvent | TouchEvent) => {
      const p = 'touches' in e ? e.touches[0] : e
      if (p && hit(p, e.target)) e.preventDefault()
    }
    window.addEventListener('pointerdown', press)
    window.addEventListener('mousedown', guard)
    window.addEventListener('touchstart', guard, { passive: false })
    return () => {
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('mousedown', guard)
      window.removeEventListener('touchstart', guard)
    }
  }, [enabled, drop])

  return (
    <AnticHost canvasRef={ref} bleed={[0, SIDE, drop, SIDE]} className={className} style={style}>
      {children}
    </AnticHost>
  )
}

/** Distance from (x, y) to the path the pointer took since the last frame, so a fast swipe cannot jump over it. */
function pathDist(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  const dx = bx - ax
  const dy = by - ay
  const k = ax < -1e3 ? 1 : clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(ax + dx * k - x, ay + dy * k - y)
}
