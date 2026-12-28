// Lets Node load the app's modules as they are. Vite's special imports are replaced by small stand-ins.
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return stub('');
    if (specifier.endsWith('?worker&url')) return stub('export default "./worker.js"');
    if (specifier === 'maplibre-gl') return next(new URL('./maplibre.mjs', import.meta.url).href, context);
    const found = next(specifier, context);
    return specifier.endsWith('.json') ? { ...found, importAttributes: { type: 'json' } } : found;
  },
  load(url, context, next) {
    // A test can bring its own species: the public data has none that share a house.
    if (globalThis.$species && url.endsWith('/data/species.json')) return { format: 'json', source: JSON.stringify({ species: globalThis.$species }), shortCircuit: true };
    const loaded = next(url, context);
    if (!/\/src\/[^?]*\.ts$/.test(url)) return loaded;
    // Same length on purpose: the coverage report refers to positions in the file.
    return { ...loaded, source: String(loaded.source).replaceAll('import.meta.env', 'globalThis.$env').replaceAll('import.meta.glob', 'globalThis.$glob') };
  },
});

globalThis.$env = { DEV: false, PROD: true };
const IMAGES = new URL('../../src/animal-images/', import.meta.url);
globalThis.$glob = () => Object.fromEntries(readdirSync(IMAGES).map((d) => [`./animal-images/${d}`, `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL(d, IMAGES), 'utf8'))}`]));
