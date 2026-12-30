const prefersStill = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// A circle that grows on the in-breath and shrinks on the out-breath. With
// reduced motion on it stays one size, and only its colour changes.
export function BreathShape({ fill, color, size }: { fill: number; color: string; size: string }) {
  const scale = prefersStill() ? 0.8 : 0.3 + 0.7 * fill
  return (
    <div
      aria-hidden
      style={{ width: size, height: size, borderRadius: 999, background: color, transform: `scale(${scale})`, flexShrink: 0 }}
    />
  )
}
