/**
 * Hosting builds run `npm run build` with production dependencies only, so the
 * build must not rely on devDependencies (previously `cross-env`). This wrapper
 * sets SKIP_DB_SETUP without any extra package and then runs the same steps as
 * before: build the Next.js frontend, then publish its standalone output.
 *
 * Database migrations and the first-run seed are applied by the server at
 * runtime (`ensureDbSynced`), so a build machine never needs database access.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(label, command, args, extraEnv = {}, useShell = false) {
  // Windows resolves npm through npm.cmd, which needs a shell. The command is
  // passed as one static string in that case (no argument array next to a
  // shell), and Node itself is launched directly so paths with spaces work.
  const useCmd = useShell && process.platform === "win32";
  const cmd = useCmd ? [command, ...args].join(" ") : command;
  const cmdArgs = useCmd ? [] : args;
  console.log(`[build] ${label}: ${cmd} ${cmdArgs.join(" ")}`.trimEnd());
  const result = spawnSync(cmd, cmdArgs, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
    shell: useCmd,
  });
  if (result.error) {
    console.error(`[build] ${label} failed to start: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[build] ${label} failed with exit code ${result.status ?? "unknown"}`);
    process.exit(result.status ?? 1);
  }
}

run("frontend", "npm", ["run", "build", "-w", "frontend"], { SKIP_DB_SETUP: "true" }, true);
run("publish", process.execPath, [path.join(root, "frontend", "scripts", "publish-next-output.mjs")]);
console.log("[build] done");
