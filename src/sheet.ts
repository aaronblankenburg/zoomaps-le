/** The bar below the map can be pulled up and down with the finger, in three steps: line, half, everything. */
interface Host {
  panel: HTMLElement; line: HTMLElement; sheet: HTMLElement;
  /** Wide screens show everything at once. */
  isWide(): boolean;
  isOpen(): boolean;
  setOpen(on: boolean): void;
  /** Swipe on the card of a place. */
  card: HTMLElement; closeCard(): void; expandCard(): void;
}
const START = 4; // pixels until a touch counts as pulling
const FLING = 0.4; // pixels per millisecond

export function startSheet(h: Host) {
  const { panel, line, sheet, card } = h;
  let touch: { x: number; y: number; from: number; onCard: boolean; mode: 'open' | 'pull' | 'other'; last: [number, number]; speed: number } | null = null;
  let timer = 0;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const steps = () => {
    const low = line.offsetHeight, max = Math.max(low, Math.min(sheet.scrollHeight + 2, innerHeight * 0.78)), half = Math.min(max, innerHeight * 0.33);
    return max - half < 60 ? [low, max] : [low, half, max];
  };
  const setHeight = (px: number | null) => { sheet.style.height = px === null ? '' : `${px}px`; };
  const stopAnimation = () => { clearTimeout(timer); sheet.style.transition = ''; };
  function settle(to: number, all: number[]) {
    const done = () => {
      sheet.style.transition = '';
      if (to === all[0]) h.setOpen(false);
      // Fully open it follows its content, which changes with the route.
      if (to !== all[1] || all.length < 3) setHeight(null);
    };
    if (calm()) { setHeight(to); done(); return; }
    sheet.style.transition = 'height .2s ease-out';
    setHeight(to);
    timer = setTimeout(done, 220);
  }

  panel.addEventListener('touchstart', (e) => {
    touch = null;
    const target = e.target as Element, onCard = card.contains(target);
    if (e.touches.length !== 1 || h.isWide() || !(onCard || line.contains(target) || sheet.contains(target))) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!onCard) stopAnimation();
    touch = { x, y, from: 0, onCard, mode: 'open', last: [y, e.timeStamp], speed: 0 };
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (!touch || touch.mode === 'other') return;
    const { clientX, clientY: y } = e.touches[0], dy = y - touch.y, dx = clientX - touch.x;
    if (touch.mode === 'open') {
      if (Math.hypot(dx, dy) < START) return;
      const open = h.isOpen(), all = open ? steps() : [], up = dy < 0;
      const pulls = Math.abs(dy) > Math.abs(dx) && (touch.onCard || (open ? (up ? sheet.offsetHeight < all.at(-1)! - 4 : sheet.scrollTop <= 0) : up));
      if (!pulls) { touch.mode = 'other'; return; }
      touch.mode = 'pull';
      if (!touch.onCard) {
        if (!open) { h.setOpen(true); touch.from = line.offsetHeight; } else touch.from = sheet.offsetHeight;
      }
    }
    e.preventDefault();
    const dt = e.timeStamp - touch.last[1];
    if (dt > 0) { touch.speed = (y - touch.last[0]) / dt; touch.last = [y, e.timeStamp]; }
    if (touch.onCard) { card.style.transform = `translateY(${Math.max(0, dy)}px)`; return; }
    const all = steps();
    setHeight(Math.max(all[0], Math.min(all.at(-1)!, touch.from - dy)));
  }, { passive: false });
  const end = (e: TouchEvent) => {
    const g = touch;
    touch = null;
    if (g?.mode !== 'pull') return;
    // Whoever stops before letting go does not fling.
    const speed = e.timeStamp - g.last[1] > 100 ? 0 : g.speed, way = g.last[0] - g.y;
    if (g.onCard) {
      card.style.transform = '';
      if (e.type === 'touchcancel') return;
      if (way > 50 || speed > FLING) h.closeCard(); else if (way < -40 || speed < -FLING) h.expandCard();
      return;
    }
    const all = steps(), now = sheet.offsetHeight;
    const to = speed > FLING ? all.filter((x) => x < now - 1).at(-1) ?? all[0] : speed < -FLING ? all.find((x) => x > now + 1) ?? all.at(-1)!
      : all.reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
    settle(to, all);
  };
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
  /** Opened or closed with a button: back to its natural height. */
  return () => { if (touch?.mode === 'pull') return; stopAnimation(); setHeight(null); };
}
