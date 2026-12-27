const RAD = Math.PI / 180;
export const rounded = (w: number) => ((w % 360) + 360) % 360;
/** Shortest turn from a to b, −180 to 180. */
export const rotation = (a: number, b: number) => rounded(b - a + 180) - 180;

/**
 * Heading (degrees from north, clockwise) and tilt (0 = lying flat, 90 = upright) from the angles of
 * DeviceOrientation. screenAngle: rotation of the screen, 0 in portrait.
 * If the phone lies flat its top edge counts, if it is upright its back. The sum of both always fits.
 */
export function heading(alpha: number, beta: number, gamma: number, screenAngle = 0): { direction: number; top: number; tilt: number } {
  const [sa, ca, sb, cb, sg, cg] = [alpha, beta, gamma].flatMap((w) => [Math.sin(w * RAD), Math.cos(w * RAD)]);
  const [ss, cs] = [Math.sin(screenAngle * RAD), Math.cos(screenAngle * RAD)];
  const x = [ca * cg - sa * sb * sg, cg * sa + ca * sb * sg], y = [-cb * sa, ca * cb];
  const behind = [-(ca * sg + cg * sa * sb), -(sa * sg - ca * cg * sb)];
  const edge = [y[0] * cs + x[0] * ss, y[1] * cs + x[1] * ss];
  const angle = (v: number[]) => rounded(Math.atan2(v[0], v[1]) / RAD);
  return { direction: angle([edge[0] + behind[0], edge[1] + behind[1]]), top: angle(edge), tilt: Math.acos(Math.max(-1, Math.min(1, cb * cg))) / RAD };
}
/** Map pitch for the way the phone is held: flat from above, at a normal reading angle looking ahead. */
export const mapPitch = (tilt: number) => Math.max(0, Math.min(68, tilt * 1.25));
