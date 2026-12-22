import { useEffect, useRef, useState } from 'react';

/** A number that runs to its target; it jumps when `ms` is 0 and for people who prefer less motion. */
export function useGlide(target: number, ms: number): number {
  const [value, set] = useState(target);
  const latest = useRef(target);
  useEffect(() => {
    if (latest.current === target) return;
    const from = latest.current;
    const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : ms || 1;
    let start = 0;
    let id = requestAnimationFrame(function step(now) {
      start ||= now;
      const k = Math.min(1, (now - start) / time);
      latest.current = from + (target - from) * (1 - (1 - k) ** 3);
      set(latest.current);
      if (k < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [target, ms]);
  return ms ? value : target;
}
