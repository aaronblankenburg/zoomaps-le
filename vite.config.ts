import { createHash } from 'node:crypto';
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Schreibt sw.js mit der vollständigen Dateiliste; die Version ist der Hash aller Inhalte. */
function offline(): Plugin {
  let ziel = 'dist';
  return {
    name: 'tierpfad-offline',
    apply: 'build',
    configResolved(c) { ziel = c.build.outDir; },
    async closeBundle() {
      await copyFile('node_modules/maplibre-gl/LICENSE.txt', join(ziel, 'lizenz-maplibre.txt'));
      await copyFile('node_modules/@fontsource/chelsea-market/LICENSE', join(ziel, 'lizenz-schrift.txt'));
      const alle = (await readdir(ziel, { recursive: true, withFileTypes: true })).filter((d) => d.isFile())
        .map((d) => relative(ziel, join(d.parentPath, d.name))).filter((d) => d !== 'sw.js' && !d.endsWith('.map')).sort();
      const vorlage = await readFile('src/sw.js', 'utf8');
      const hash = createHash('sha256').update(vorlage);
      for (const d of alle) hash.update(d).update(await readFile(join(ziel, d)));
      const liste = alle.map((d) => (d === 'index.html' ? './' : `./${d}`));
      await writeFile(join(ziel, 'sw.js'), vorlage
        .replace('/*DATEIEN*/[]', JSON.stringify(liste)).replace("/*VERSION*/''", `'${hash.digest('hex').slice(0, 12)}'`));
    },
  };
}

export default defineConfig({
  // Relativ, damit die App unter jedem Unterpfad (https://name.github.io/repo/) läuft.
  base: './',
  plugins: [offline()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
