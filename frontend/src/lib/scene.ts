// Kept apart from the 3D code, so pages can use it without loading three.js.
export const MODULE_COLOR: Record<string, string> = { 'SP-440B': '#11151b' };
export const DEFAULT_MODULE = '#1b2c4d';

export function dateOf(day: number, hour: number): Date {
  const offset = day >= 87 && day < 304 ? 2 : 1; // German summer time
  return new Date(Date.UTC(2027, 0, day, 0, Math.round((hour - offset) * 60)));
}
