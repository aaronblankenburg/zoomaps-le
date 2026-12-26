import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { text } from 'node:stream/consumers';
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

/** Nimmt im Entwicklungsserver verschobene Orte an und schreibt sie nach data/tiere.json oder data/einrichtungen.json. */
function bearbeiten(): Plugin {
  let ruheBis = 0;
  let kette: Promise<unknown> = Promise.resolve();
  return {
    name: 'tierpfad-bearbeiten',
    apply: 'serve',
    configureServer(server) {
      const setze = async (eingabe: string) => {
        ruheBis = Infinity;
        try {
          const p = spawn(process.execPath, ['scripts/ort-setzen.mjs'], { cwd: server.config.root });
          p.stdin.end(eingabe);
          const [aus, fehler, code] = await Promise.all([text(p.stdout), text(p.stderr), new Promise((ok) => p.on('close', ok))]);
          if (code !== 0) throw new Error(fehler.trim());
          return aus.trim().split('\n').at(-1)!;
        } finally { ruheBis = Date.now() + 1500; }
      };
      server.middlewares.use('/__ort', (q, r) => {
        // JSON als Typ zu verlangen, sperrt einfache Formulare fremder Seiten aus.
        if (q.method !== 'POST' || q.headers['content-type'] !== 'application/json') { r.writeHead(405).end(); return; }
        // Nacheinander, damit sich zwei Änderungen nicht gegenseitig überschreiben.
        kette = kette.then(() => text(q)).then(setze)
          .then((a) => r.writeHead(200, { 'content-type': 'application/json' }).end(a), (f: Error) => r.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(f.message));
      });
    },
    // Eigene Änderungen sollen die Seite nicht mitten im Bearbeiten neu laden.
    hotUpdate({ file }) { if (Date.now() < ruheBis && /\/data\/(tiere|einrichtungen|karte)\.json$/.test(file)) return []; },
  };
}

export default defineConfig({
  // Relativ, damit die App unter jedem Unterpfad (https://name.github.io/repo/) läuft.
  base: './',
  plugins: [offline(), bearbeiten()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
