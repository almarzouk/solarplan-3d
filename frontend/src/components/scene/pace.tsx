'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

/** Pixels of one picture while the view moves on a small graphics card, and the lowest ratio to the pixels of the page. */
const MOVING = 1_400_000;
const COARSEST = 0.8;
/** Seconds after which the next picture is late. */
const LATE = 0.024;
const REST = 200; // milliseconds

/** Whether this device has a small graphics card, and whether that is certain. The next scene of the visit knows it too. */
const card = { small: false, certain: false };
const NOTHING = { late: 0, seconds: 0, n: 0, before: 0 };

/** Pictures come late: try fewer pixels. If that does not help, something else sets the pace, for instance a phone that saves power. */
function judge(m: typeof NOTHING, seconds: number, loaded: boolean) {
  if (!card.small) {
    m.late = Math.max(0, m.late + (seconds > LATE ? 2 : -1));
    m.seconds = m.late && m.seconds + seconds;
    m.n = m.late && m.n + 1;
    if (m.late < 8) return;
    card.small = true;
    Object.assign(m, { before: m.seconds / m.n, seconds: 0, n: 0 });
  } else if (++m.n > 2) {
    m.seconds += seconds; // the two before were still sharp ones
    if (m.n < 14) return;
    card.small = m.seconds / 12 < m.before * 0.85;
    card.certain = loaded;
    Object.assign(m, { late: 0, seconds: 0, n: 0 });
  }
}

/** A small graphics card gets fewer pixels while one picture follows the other, and a sharp picture as soon as the view rests. */
export function Pace() {
  const { gl, get, invalidate } = useThree();
  const { width, height } = useThree((s) => s.size);
  const full = useThree((s) => s.viewport.dpr);
  const pictures = useRef(0); // since the last rest
  const seen = useRef({ ...NOTHING });
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);

  useFrame(({ clock }, seconds) => {
    const moving = ++pictures.current > 2; // the time before the first picture was the rest
    if (moving && !card.certain) judge(seen.current, seconds, clock.elapsedTime > 3);
    const ratio = moving && card.small ? Math.min(full, Math.max(COARSEST, Math.sqrt(MOVING / (width * height)))) : full;
    if (gl.getPixelRatio() !== ratio) gl.setPixelRatio(ratio);
    clearTimeout(rest.current);
    rest.current = setTimeout(function stop() {
      if (get().internal.frames > 0) {
        rest.current = setTimeout(stop, REST); // the next picture is only late
        return;
      }
      pictures.current = 0;
      // While a page loads, every device is late.
      if (!card.certain) {
        card.small = false;
        seen.current = { ...NOTHING };
      }
      if (gl.getPixelRatio() !== full) invalidate();
    }, REST);
  });
  useEffect(() => () => clearTimeout(rest.current), []);
  return null;
}
