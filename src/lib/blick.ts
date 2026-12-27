const RAD = Math.PI / 180;
export const rund = (w: number) => ((w % 360) + 360) % 360;
/** Kürzester Weg von a nach b, −180 bis 180. */
export const drehung = (a: number, b: number) => rund(b - a + 180) - 180;

/**
 * Blickrichtung (Grad ab Norden, im Uhrzeigersinn) und Neigung (0 = liegt flach, 90 = aufrecht) aus den
 * Winkeln von DeviceOrientation. schirm: Drehung des Bildschirms, 0 im Hochformat.
 * Liegt das Handy flach, zählt seine Oberkante, steht es aufrecht, die Rückseite. Die Summe beider passt immer.
 */
export function blick(alpha: number, beta: number, gamma: number, schirm = 0): { richtung: number; oben: number; neigung: number } {
  const [sa, ca, sb, cb, sg, cg] = [alpha, beta, gamma].flatMap((w) => [Math.sin(w * RAD), Math.cos(w * RAD)]);
  const [ss, cs] = [Math.sin(schirm * RAD), Math.cos(schirm * RAD)];
  const x = [ca * cg - sa * sb * sg, cg * sa + ca * sb * sg], y = [-cb * sa, ca * cb];
  const hinten = [-(ca * sg + cg * sa * sb), -(sa * sg - ca * cg * sb)];
  const kante = [y[0] * cs + x[0] * ss, y[1] * cs + x[1] * ss];
  const winkel = (v: number[]) => rund(Math.atan2(v[0], v[1]) / RAD);
  return { richtung: winkel([kante[0] + hinten[0], kante[1] + hinten[1]]), oben: winkel(kante), neigung: Math.acos(Math.max(-1, Math.min(1, cb * cg))) / RAD };
}
/** Kartenneigung zur Haltung des Handys: flach von oben, in normaler Lesehaltung schräg voraus. */
export const kartenneigung = (neigung: number) => Math.max(0, Math.min(68, neigung * 1.25));
