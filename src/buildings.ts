/** Buildings, haze and disappearing roofs of the 3D view, drawn as WebGL layers of MapLibre. */
import type { CustomLayerInterface, Map as MapView } from 'maplibre-gl';
import type { Point } from './lib/geo.ts';
import data from '../data/buildings.json';

/** Haze in metres from the centre of the view: starts here, almost everything is gone there. */
export const HAZE: [from: number, to: number] = [45, 190];
/** What stays of an opened house as an outline of its walls, in metres. */
const STUB = 1.2;

interface Building { own?: number; open?: number; zone?: string; /** outlines of all its parts */ rings: number[][][]; v: number[]; roof: number[]; wall: number[]; edges: number[] }
type Colour = [number, number, number];
const ROOFS: Record<string, Colour> = { Asien: [0.80, 0.36, 0.27], Pongoland: [0.36, 0.55, 0.33], Afrika: [0.80, 0.58, 0.22], Südamerika: [0.86, 0.48, 0.24], Gondwanaland: [0.60, 0.66, 0.30], 'Gründer-Garten': [0.62, 0.40, 0.27] };

const RAD = Math.PI / 180, [LON, LAT] = data.origin, METRES = 6378137 * Math.cos(LAT * RAD);
const north = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) * METRES;
const toLocal = ([lon, lat]: Point): [number, number] => [(lon - LON) * RAD * METRES, north(lat) - north(LAT)];

/** Distance to the outline, 0 inside. */
function distanceTo([x, y]: number[], ring: number[][]): number {
  let within = false, d = Infinity;
  for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[k], dx = bx - ax, dy = by - ay;
    if ((ay > y) !== (by > y) && x < (dx * (y - ay)) / dy + ax) within = !within;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return within ? 0 : d;
}
const nearest = (p: number[], b: Building) => Math.min(...b.rings.map((r) => distanceTo(p, r)));
const area = (r: number[][]) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

const HAZE_GLSL = `uniform vec2 centre; uniform vec3 fog;
float haze(vec2 p) { return .96 * smoothstep(${HAZE[0].toFixed(1)}, ${HAZE[1].toFixed(1)}, distance(p, centre)); }`;
const VERTEX = `in vec3 position; in vec3 colour; out vec3 world; out vec3 shade; uniform mat4 matrix;
void main() { world = position; shade = colour; gl_Position = matrix * vec4(position, 1.); }`;
const FRAGMENT = `in vec3 world; in vec3 shade; out vec4 result; uniform float alpha; uniform int part; ${HAZE_GLSL}
void main() {
  // part 0: everything, 1: only the outline near the ground, 2: only what lies above it.
  if ((part == 1 && world.z > ${STUB.toFixed(1)}) || (part == 2 && world.z <= ${STUB.toFixed(1)})) discard;
  // A little darker near the ground, so that houses stand instead of floating.
  vec3 c = mix(shade * mix(.8, 1., smoothstep(0., 5., world.z)), fog, haze(world.xy));
  result = vec4(c * alpha, alpha);
}`;
const GROUND = `in vec3 world; in vec3 shade; out vec4 result; ${HAZE_GLSL} void main() { float h = haze(world.xy); result = vec4(fog * h, h); }`;

function program(gl: WebGL2RenderingContext, fragment: string) {
  const p = gl.createProgram()!;
  gl.bindAttribLocation(p, 0, 'position'); gl.bindAttribLocation(p, 1, 'colour');
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${source}`);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'shader');
  const places = new Map<string, WebGLUniformLocation | null>();
  return { use: () => gl.useProgram(p), at: (name: string) => { if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name)); return places.get(name)!; } };
}
/** Metres to the screen. Multiplied in double precision, otherwise everything trembles when zoomed in. */
function metresToScreen(m: ArrayLike<number>): Float32Array {
  const s = 1 / (2 * Math.PI * METRES), x = LON / 360 + 0.5, y = 0.5 - north(LAT) / (2 * Math.PI * METRES), o = new Float32Array(16);
  for (let r = 0; r < 4; r++) { o[r] = m[r] * s; o[4 + r] = -m[4 + r] * s; o[8 + r] = m[8 + r] * s; o[12 + r] = m[r] * x + m[4 + r] * y + m[12 + r]; }
  return o;
}

type Range = [first: number, count: number];
export class Buildings {
  contrast = false;
  private houses = (data.buildings as Building[]).map((b) => ({ ...b, reach: Math.min(45, Math.max(14, Math.sqrt(b.rings.reduce((s, r) => s + area(r), 0)) * 0.4)), height: Math.max(...b.v.filter((_, i) => i % 3 === 2)) / 10, opening: 0 }));
  private map: MapView;
  constructor(map: MapView) { this.map = map; }

  /** 0 closed, 1 open: how far the roof over a point has disappeared. */
  openingAt(p: Point): number { const q = toLocal(p); return Math.max(0, ...this.houses.filter((b) => b.open && nearest(q, b) === 0).map((b) => b.opening)); }

  /** Two layers: haze over the ground and paths, above it the houses. */
  layers(): CustomLayerInterface[] {
    const { houses, map } = this;
    const centre = () => { const { lng, lat } = map.getCenter(); return toLocal([lng, lat]); };
    const fog = (gl: WebGL2RenderingContext, p: ReturnType<typeof program>, m: ArrayLike<number>) => {
      p.use();
      gl.uniformMatrix4fv(p.at('matrix'), false, metresToScreen(m));
      gl.uniform2f(p.at('centre'), ...centre());
      gl.uniform3f(p.at('fog'), ...((this.contrast ? [0.92, 0.92, 0.92] : [0.925, 0.925, 0.87]) as Colour));
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    };
    const upload = (gl: WebGL2RenderingContext, p: number[]) => {
      const a = gl.createVertexArray()!;
      gl.bindVertexArray(a);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STATIC_DRAW);
      for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 3, gl.FLOAT, false, 24, k * 12); }
      gl.bindVertexArray(null);
      return a;
    };
    let ground: ReturnType<typeof program>, groundShape: WebGLVertexArrayObject, solid: ReturnType<typeof program>;
    const shapes = new Map<boolean, { tris: WebGLVertexArrayObject; lines: WebGLVertexArrayObject; each: Map<Building, [Range, Range]> }>();
    return [{
      id: 'haze', type: 'custom', renderingMode: '3d',
      onAdd: (_, g) => { const gl = g as WebGL2RenderingContext, w = 4000; ground = program(gl, GROUND); groundShape = upload(gl, [[-w, -w], [w, -w], [w, w], [-w, -w], [w, w], [-w, w]].flatMap((p) => [...p, 0, 0, 0, 0])); },
      render: (g, o) => {
        const gl = g as WebGL2RenderingContext;
        fog(gl, ground, o.defaultProjectionData.mainMatrix as unknown as number[]);
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(groundShape); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.bindVertexArray(null);
      },
    }, {
      id: 'houses', type: 'custom', renderingMode: '3d',
      onAdd: (_, g) => {
        const gl = g as WebGL2RenderingContext;
        solid = program(gl, FRAGMENT);
        for (const contrast of [false, true]) {
          const tris: number[] = [], lines: number[] = [], each = new Map<Building, [Range, Range]>();
          for (const b of houses) {
            const from: [number, number] = [tris.length / 6, lines.length / 6], corner = (i: number) => [b.v[i * 3] / 10, b.v[i * 3 + 1] / 10, b.v[i * 3 + 2] / 10];
            const roof: Colour = contrast ? [0.62, 0.62, 0.62] : b.own ? ROOFS[b.zone ?? ''] ?? [0.66, 0.46, 0.34] : [0.74, 0.72, 0.69], wall: Colour = contrast ? [0.95, 0.95, 0.95] : b.own ? [0.97, 0.91, 0.79] : [0.88, 0.87, 0.84];
            for (const [list, colour] of [[b.roof, roof], [b.wall, wall]] as const) for (let i = 0; i < list.length; i += 3) {
              const [p, q, r] = [corner(list[i]), corner(list[i + 1]), corner(list[i + 2])], u = q.map((x, k) => x - p[k]), w = r.map((x, k) => x - p[k]);
              const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
              // Roofs always face up. Walls: light from the south-west, whichever way round their corners run.
              const light = colour === roof ? (Math.sign(n[2]) || 1) * (n[0] * -0.45 + n[1] * -0.55 + n[2] * 0.7) / l : (n[0] * -0.45 + n[1] * -0.55) / l, f = 0.70 + 0.36 * Math.max(0, light);
              for (const c of [p, q, r]) tris.push(...c, ...colour.map((x) => x * f));
            }
            for (const i of b.edges) lines.push(...corner(i), ...(contrast ? [0, 0, 0] : [0.42, 0.32, 0.22]));
            each.set(b, [[from[0], tris.length / 6 - from[0]], [from[1], lines.length / 6 - from[1]]]);
          }
          shapes.set(contrast, { tris: upload(gl, tris), lines: upload(gl, lines), each });
        }
      },
      render: (g, o) => {
        const gl = g as WebGL2RenderingContext, s = shapes.get(this.contrast)!, at = centre();
        fog(gl, solid, o.defaultProjectionData.mainMatrix as unknown as number[]);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.depthRange(0, 1);
        const draw = ([tris, lines]: [Range, Range], part: number, alpha: number, withLines = true) => {
          gl.uniform1i(solid.at('part'), part); gl.uniform1f(solid.at('alpha'), alpha);
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
          gl.bindVertexArray(s.tris); gl.drawArrays(gl.TRIANGLES, ...tris);
          gl.disable(gl.POLYGON_OFFSET_FILL);
          if (withLines) { gl.uniform1f(solid.at('alpha'), alpha * 0.7); gl.bindVertexArray(s.lines); gl.drawArrays(gl.LINES, ...lines); }
        };
        const smooth = (from: number, to: number, d: number) => { const t = Math.max(0, Math.min(1, (from - d) / (from - to))); return t * t * (3 - 2 * t); };
        // Points on the ground below the line from the camera to the centre, with the height of that line.
        const turn = map.getBearing() * RAD, slope = 1 / Math.tan(Math.max(1, map.getPitch()) * RAD);
        const sight = Array.from({ length: 14 }, (_, i) => 3 * (i + 1)).map((m) => ({ p: [at[0] - Math.sin(turn) * m, at[1] - Math.cos(turn) * m], height: m * slope }));
        const fading: { b: (typeof houses)[number]; d: number }[] = [];
        let run: [Range, Range] | null = null;
        for (const b of houses) {
          const d = nearest(at, b);
          b.opening = b.open ? smooth(b.reach, 4, d) : 0;
          // Whatever stands between the camera and the centre steps aside as well.
          if (d < 60 && b.opening < 1) for (const { p, height } of sight) if (height < b.height + 4) b.opening = Math.max(b.opening, smooth(12, 4, nearest(p, b)));
          if (b.opening > 0) { fading.push({ b, d }); if (run) draw(run, 0, 1); run = null; continue; }
          const [tris, lines] = s.each.get(b)!;
          // Neighbours in memory are drawn in one go.
          if (run) { run[0][1] += tris[1]; run[1][1] += lines[1]; } else run = [[...tris], [...lines]];
        }
        if (run) draw(run, 0, 1);
        // Far ones first, so that a fading roof lets the house behind it shine through.
        for (const { b } of fading.sort((x, y) => y.d - x.d)) {
          const range = s.each.get(b)!;
          draw(range, 1, 1);
          if (b.opening === 1) continue;
          // Depth first, then colour: of the fading part only the front is seen, not every wall behind it.
          gl.colorMask(false, false, false, false); draw(range, 2, 1, false); gl.colorMask(true, true, true, true);
          draw(range, 2, 1 - b.opening);
        }
        gl.bindVertexArray(null);
      },
    }];
  }
}
