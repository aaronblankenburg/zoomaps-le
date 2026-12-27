/**
 * Reihenfolge für mehrere Ziele: immer zum nächsten, danach so lange einzelne Ziele
 * verschieben und Abschnitte umdrehen, wie es kürzer wird. Kosten dürfen je Richtung verschieden
 * sein (Einbahnwege). Nicht erreichbare Ziele (Infinity) landen am Ende.
 * bewerte ersetzt die Weglänge als Maß; anfang ist eine zusätzliche Reihenfolge zum Ausprobieren.
 */
export function ordne(vomStart: number[], kosten: number[][], bewerte?: (tour: number[], weg: (von: number, nach: number) => number) => number, anfang?: number[]): number[] {
  const n = vomStart.length;
  const teuer = 1e7;
  const k = (a: number, b: number) => Math.min(teuer, a < 0 ? vomStart[b] : kosten[a][b]);
  const laenge = (t: number[]) => bewerte ? bewerte(t, k) : t.reduce((x, z, i) => x + k(i ? t[i - 1] : -1, z), 0);
  // Mehrere Anläufe, je einer mit jedem Ziel als erstem: Ein einzelner bleibt leicht in einer mittelmäßigen Lösung hängen.
  let beste: number[] = [];
  for (let erstes = anfang ? -1 : 0; erstes < n; erstes++) {
    let tour = erstes < 0 ? [...anfang!] : [erstes];
    const offen = new Set([...vomStart.keys()].filter((x) => !tour.includes(x)));
    while (offen.size) {
      const von = tour.at(-1)!;
      const z = [...offen].reduce((x, y) => (k(von, y) < k(von, x) ? y : x));
      tour.push(z);
      offen.delete(z);
    }
    let best = laenge(tour);
    for (let besser = true; besser;) {
      besser = false;
      const probiere = (t: number[]) => { const l = laenge(t); if (l < best - 0.01) { tour = t; best = l; besser = true; } };
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const t = tour.filter((_, x) => x !== i);
        t.splice(j, 0, tour[i]);
        probiere(t);
        if (i < j) probiere([...tour.slice(0, i), ...tour.slice(i, j + 1).reverse(), ...tour.slice(j + 1)]);
      }
    }
    if (!beste.length || best < laenge(beste)) beste = tour;
  }
  return beste;
}
