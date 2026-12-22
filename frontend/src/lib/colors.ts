/** From dark to bright, readable without telling the hues apart: more yearly yield means a brighter module. */
const RAMP = ['#3b3f70', '#7d5286', '#c4605a', '#f0982a', '#ffdb3d'];
export function yieldColor(v: number, low: number, high: number): string {
  const x = high > low ? Math.min(1, Math.max(0, (v - low) / (high - low))) * (RAMP.length - 1) : RAMP.length - 1;
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const part = (c: string, k: number) => parseInt(c.slice(1 + 2 * k, 3 + 2 * k), 16);
  return `#${[0, 1, 2].map((k) => Math.round(part(RAMP[i], k) + (part(RAMP[i + 1], k) - part(RAMP[i], k)) * (x - i)).toString(16).padStart(2, '0')).join('')}`;
}
export const yieldGradient = `linear-gradient(90deg, ${RAMP.join(', ')})`;
export function yieldRange(y: Record<string, number>): [number, number] {
  const v = Object.values(y);
  const [low, high] = [Math.min(...v), Math.max(...v)];
  // Small differences between equal modules should not look like large ones.
  return high - low < 0.08 * high ? [high * 0.92, high] : [low, high];
}
