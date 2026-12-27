import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { AnticHost, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { useCanvasColors } from '../../core/canvas-colors'

export interface StreakFlameGrowProps extends AnticProps {
  /** Shown next to the flame, for example the day count. */
  children?: ReactNode
  /** Length of the streak. The flame grows with it. */
  days?: number
  /** Streak length at which the flame is full size. Default 30. */
  full?: number
  /** A shower of sparks goes up every this many days. Default 7. */
  milestone?: number
  /** Height of the full-grown flame in px. Default 190. */
  size?: number
  /** Outer, middle and inner colour of the flame. */
  colors?: string[]
  /** How lively it flickers. Default 1. */
  flicker?: number
  className?: string
  style?: CSSProperties
}

interface Ember {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  age: number
  life: number
}

const COLORS = ['#ff4d1c', '#ff9d1c', '#ffe36b']
const { abs, exp, max, min, PI, pow, sin } = Math

/**
 * A streak flame that gets taller every day. It leans away from the cursor;
 * fan it or tap it and it roars up in a cloud of sparks.
 */
export function StreakFlameGrow({
  children,
  days = 1,
  full = 30,
  milestone = 7,
  size = 190,
  colors: flameColors = COLORS,
  flicker = 1,
  className,
  style,
  ...schedule
}: StreakFlameGrowProps) {
  const enabled = useEnabled(schedule)
  const s = useRef({
    grown: 0.1,
    heat: 0, // extra roar from fanning, tapping and milestones
    lean: 0,
    vl: 0,
    seen: days,
    wind: 0,
    embers: [] as Ember[],
  }).current

  const spark = (n: number, power: number) => {
    for (let i = 0; i < n && s.embers.length < 130; i++)
      s.embers.push({ x: rand(-0.12, 0.12), y: rand(0.1, 0.5), vx: rand(-0.5, 0.5) * power, vy: rand(0.5, 1.5) * power, r: rand(1.2, 3.2), age: 0, life: rand(0.7, 1.7) })
  }

  const draw = ({ ctx, w, h, dt, t: time, pointer, reduced }: Frame) => {
    const colors = palette.current
    ctx.clearRect(0, 0, w, h)
    const t = reduced ? 0.6 : time * flicker
    const cx = w / 2
    const ground = h - 26
    const goal = 0.3 + 0.7 * pow(clamp(days / max(1, full), 0, 1), 0.6)
    s.grown += (goal - s.grown) * (reduced ? 1 : min(1, dt * 3.5))
    s.heat *= exp(-dt * 1.7)
    if (reduced) s.heat = 0

    /* air: the cursor pushes the flame over, a fast one feeds it */
    const H0 = size * s.grown
    const near = pointer.inside ? max(0, 1 - abs(pointer.x - cx) / (size * 0.75)) * +(pointer.y > ground - H0 * 1.35 && pointer.y < ground + 20) : 0
    const speed = min(2000, Math.hypot(pointer.vx, pointer.vy))
    s.wind = near * (clamp((cx - pointer.x) / 60, -1, 1) * 0.32 + clamp(pointer.vx / 1500, -1, 1) * 0.75)
    if (near && speed > 350) {
      s.heat = min(1.1, s.heat + speed * near * dt * 0.0035)
      if (Math.random() < dt * 26) spark(1, 1)
    }
    s.vl += ((s.wind - s.lean) * 70 - s.vl * 9) * dt
    s.lean = reduced ? 0 : s.lean + s.vl * dt

    const H = H0 * (1 + s.heat * 0.42)
    const W = H * 0.3 * (1 + s.heat * 0.12)
    const glow = ctx.createRadialGradient(cx, ground - H * 0.4, 4, cx, ground - H * 0.4, H * 0.95)
    glow.addColorStop(0, colors[0] || COLORS[0])
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.26 + s.heat * 0.18 + sin(t * 9) * 0.02
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.globalAlpha = 1

    // tongues: a tall one, two licks at its sides, then the hotter layers inside
    tongue(ctx, cx - W * 0.42, ground, W * 0.62, H * (0.56 + 0.09 * sin(t * 6.1)), t + 3, colors[0] || COLORS[0], -0.12)
    tongue(ctx, cx + W * 0.44, ground, W * 0.6, H * (0.62 + 0.1 * sin(t * 5.3 + 2)), t + 7, colors[0] || COLORS[0], 0.12)
    tongue(ctx, cx, ground, W, H * (1 + 0.05 * sin(t * 7.7)), t, colors[0] || COLORS[0], 0)
    tongue(ctx, cx - W * 0.22, ground, W * 0.5, H * (0.44 + 0.06 * sin(t * 6.9)), t + 4, colors[1] || COLORS[1], -0.06)
    tongue(ctx, cx + W * 0.05, ground, W * 0.72, H * (0.72 + 0.06 * sin(t * 8.3 + 1)), t + 1, colors[1] || COLORS[1], 0)
    tongue(ctx, cx, ground, W * 0.44, H * (0.42 + 0.05 * sin(t * 9.1)), t + 2, colors[2] || COLORS[2], 0)
    ctx.globalAlpha = 0.85
    tongue(ctx, cx, ground, W * 0.22, H * 0.2, t + 5, '#fffbe8', 0)

    if (Math.random() < dt * (1.2 + s.heat * 34) && !reduced) spark(1, 0.8 + s.heat)
    for (let i = s.embers.length - 1; i >= 0; i--) {
      const e = s.embers[i]
      e.age += dt / e.life
      if (e.age > 1) {
        s.embers.splice(i, 1)
        continue
      }
      e.vx += (sin(t * 5 + i * 2) * 0.7 + s.lean * 1.6) * dt
      e.vy *= exp(-dt * 0.8)
      e.x += e.vx * dt
      e.y += e.vy * dt
      ctx.globalAlpha = min(1, 2 * (1 - e.age))
      ctx.fillStyle = e.age < 0.4 ? colors[2] || COLORS[2] : colors[1] || COLORS[1]
      ctx.beginPath()
      ctx.arc(cx + e.x * size, ground - e.y * size, e.r * (1 - e.age * 0.6), 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    // a flame never stands still; it is the whole point of this one
    return !reduced
  }

  /** A teardrop of fire with a waving tip. */
  const tongue = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, H: number, t: number, fill: string, tilt: number) => {
    const N = 14
    const mid = (u: number) => x + (s.lean + tilt) * H * u * u + sin(t * 6 - u * 4.6) * r * 0.26 * u * (1.15 - u * 0.4)
    const half = (u: number) => r * pow(sin(PI * pow(u * 0.93 + 0.07, 0.62)), 0.85) * (1 + 0.07 * sin(t * 8 + u * 9))
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(mid(0), y)
    const px: number[] = []
    for (let i = 0; i <= N; i++) px.push(mid(i / N) - max(0, half(i / N)))
    for (let i = N; i >= 0; i--) px.push(mid(i / N) + max(0, half(i / N)))
    for (let k = 0; k < px.length - 1; k++) {
      const a = k <= N ? k : 2 * N + 1 - k
      const b = k + 1 <= N ? k + 1 : 2 * N - k
      const ya = y - (a / N) * H
      const yb = y - (b / N) * H
      ctx.quadraticCurveTo(px[k], ya, (px[k] + px[k + 1]) / 2, (ya + yb) / 2)
    }
    ctx.closePath()
    ctx.fill()
  }

  const canvas = useAnticCanvas(draw, enabled)
  const palette = useCanvasColors(canvas, flameColors, enabled)
  const { ref, wake } = canvas
  useEffect(() => {
    if (days > s.seen) {
      const big = milestone > 0 && Math.floor(days / milestone) > Math.floor(s.seen / milestone)
      s.heat = min(1.3, s.heat + (big ? 1.2 : 0.5))
      spark(big ? 60 : 8, big ? 1.5 : 1)
    }
    s.seen = days
    wake()
  }, [days, milestone])

  return (
    <div data-antic="" className={className} style={{ display: 'inline-flex', alignItems: 'flex-end', ...style }}>
      <AnticHost canvasRef={ref} bleed={[size * 0.75, size * 0.55, 26, size * 0.55]} style={{ width: size * 0.62, height: size, flex: 'none' }}>
        {enabled && (
          <button
            type="button"
            aria-label="Stoke the flame"
            onClick={() => {
              s.heat = min(1.3, s.heat + 0.75)
              s.vl += rand(-2, 2)
              spark(22, 1.25)
              wake()
            }}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', padding: 0, border: 0, background: 'none', cursor: 'pointer', touchAction: 'manipulation' }}
          />
        )}
      </AnticHost>
      {children}
    </div>
  )
}
