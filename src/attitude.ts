import { heading, rotation, rounded } from './lib/heading.ts';

interface Attitude extends DeviceOrientationEvent { webkitCompassHeading?: number }
type WithPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Must run directly from a tap, otherwise iOS refuses. */
export async function requestSensors(): Promise<boolean> {
  const D = (globalThis as { DeviceOrientationEvent?: WithPermission }).DeviceOrientationEvent;
  if (!D) return false;
  try { return !D.requestPermission || await D.requestPermission() === 'granted'; } catch { return false; }
}

/** Reports the heading (null without a compass) and the tilt of the phone. Returns the function that switches it off. */
export function watchAttitude(notify: (direction: number | null, tilt: number) => void): () => void {
  let absoluteSeen = false, offset: number | null = null;
  const onEvent = (e: Event) => {
    const { alpha, beta, gamma, webkitCompassHeading: compassHeading, absolute, type } = { ...readEvent(e as Attitude) };
    if (alpha === null || beta === null || gamma === null) return;
    const hasCompass = type === 'deviceorientationabsolute' || absolute;
    // Android sends both events. Once the one with a compass has been seen, only that one counts.
    if (hasCompass) absoluteSeen = true; else if (absoluteSeen) return;
    const b = heading(alpha, beta, gamma, screen.orientation?.angle ?? 0);
    if (compassHeading !== undefined && compassHeading >= 0) {
      // iOS counts alpha from an arbitrary direction. The compass refers to the top edge and is only reliable when held flat.
      const shifted = rotation(heading(alpha, beta, gamma).top, compassHeading);
      if (offset === null) offset = shifted; else if (Math.abs(beta) < 50) offset += rotation(offset, shifted) * 0.1;
    }
    notify(hasCompass ? b.direction : offset === null ? null : rounded(b.direction + offset), b.tilt);
  };
  const readEvent = (e: Attitude) => ({ alpha: e.alpha, beta: e.beta, gamma: e.gamma, webkitCompassHeading: e.webkitCompassHeading, absolute: e.absolute, type: e.type });
  for (const n of ['deviceorientationabsolute', 'deviceorientation']) addEventListener(n, onEvent);
  return () => { for (const n of ['deviceorientationabsolute', 'deviceorientation']) removeEventListener(n, onEvent); };
}
