import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = path.join(root, 'frontend', '.next');
const dest = path.join(root, '.next');
const required = ['BUILD_ID', 'required-server-files.json', 'server', 'static', 'standalone/frontend/server.js'];
function validate(directory) {
  for (const entry of required) {
    if (!fs.existsSync(path.join(directory, entry))) {
      throw new Error(`Incomplete Next.js output: missing ${path.join(directory, entry)}`);
    }
  }
}
validate(src);
// Both paths are fixed children of the repository; never remove source output.
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, {
  recursive: true,
  filter: (file) => !['cache', 'dev'].some((folder) => file === path.join(src, folder) || file.startsWith(path.join(src, folder) + path.sep)),
});
const standalone = path.join(dest, 'standalone');
const app = path.join(standalone, 'frontend');
fs.cpSync(path.join(dest, 'static'), path.join(app, '.next', 'static'), { recursive: true });
const publicDir = path.join(root, 'frontend', 'public');
if (fs.existsSync(publicDir)) fs.cpSync(publicDir, path.join(app, 'public'), { recursive: true });
const migrationsDir = path.join(root, 'backend', 'database', 'migrations');
if (fs.existsSync(migrationsDir)) {
  fs.cpSync(migrationsDir, path.join(standalone, 'backend', 'database', 'migrations'), { recursive: true });
}
// Monorepo tracing nests the generated entry point under frontend. Expose the
// conventional entry point used by hosting platforms without relocating it.
fs.writeFileSync(path.join(standalone, 'server.js'), "require('./frontend/server.js');\n");
validate(dest);
console.log('[publish-next-output] Validated complete standalone output at .next');
