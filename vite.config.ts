import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { text } from 'node:stream/consumers';
import { defineConfig, type Plugin } from 'vite';

/** Writes sw.js with the complete file list; the version is the hash of all contents. */
function offline(): Plugin {
  let target = 'dist';
  return {
    name: 'zoopfad-offline',
    apply: 'build',
    configResolved(c) { target = c.build.outDir; },
    async closeBundle() {
      await copyFile('node_modules/maplibre-gl/LICENSE.txt', join(target, 'license-maplibre.txt'));
      await copyFile('node_modules/@fontsource/chelsea-market/LICENSE', join(target, 'license-font.txt'));
      const all = (await readdir(target, { recursive: true, withFileTypes: true })).filter((d) => d.isFile())
        .map((d) => relative(target, join(d.parentPath, d.name))).filter((d) => d !== 'sw.js' && !d.endsWith('.map')).sort();
      const template = await readFile('src/sw.js', 'utf8');
      const hash = createHash('sha256').update(template);
      for (const d of all) hash.update(d).update(await readFile(join(target, d)));
      const list = all.map((d) => (d === 'index.html' ? './' : `./${d}`));
      await writeFile(join(target, 'sw.js'), template
        .replace('/*FILES*/[]', JSON.stringify(list)).replace("/*VERSION*/''", `'${hash.digest('hex').slice(0, 12)}'`));
    },
  };
}

/** Accepts moved places in the dev server and writes them to data/animals.json or data/facilities.json. */
function editing(): Plugin {
  let quietUntil = 0;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    name: 'zoopfad-editing',
    apply: 'serve',
    configureServer(server) {
      const applyEdit = async (input: string) => {
        quietUntil = Infinity;
        try {
          const p = spawn(process.execPath, ['scripts/set-place.mjs'], { cwd: server.config.root });
          p.stdin.end(input);
          const [out, error, code] = await Promise.all([text(p.stdout), text(p.stderr), new Promise((ok) => p.on('close', ok))]);
          if (code !== 0) throw new Error(error.trim());
          return out.trim().split('\n').at(-1)!;
        } finally { quietUntil = Date.now() + 1500; }
      };
      server.middlewares.use('/__place', (q, r) => {
        // Demanding JSON as the type locks out plain forms on foreign pages.
        if (q.method !== 'POST' || q.headers['content-type'] !== 'application/json') { r.writeHead(405).end(); return; }
        // One after the other, so that two changes do not overwrite each other.
        queue = queue.then(() => text(q)).then(applyEdit)
          .then((a) => r.writeHead(200, { 'content-type': 'application/json' }).end(a), (f: Error) => r.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(f.message));
      });
    },
    // Our own changes should not reload the page in the middle of editing.
    hotUpdate({ file }) { if (Date.now() < quietUntil && /\/data\/(animals|facilities|map)\.json$/.test(file)) return []; },
  };
}

export default defineConfig({
  // Relative, so that the app runs under any subpath (https://name.github.io/repo/).
  base: './',
  plugins: [offline(), editing()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
