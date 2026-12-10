// The guard in front of every command that wipes or reloads the database (audit DATA-6): `npm run db:reset` (prisma
// migrate reset --force: every table dropped) and `npm run seed` (deletes the plans and the settings). They run only
// against a database on this computer (localhost / 127.0.0.1 / ::1), never with NODE_ENV=production (the server's
// container), unless I_KNOW_THIS_WIPES_THE_DATABASE=1 says it is meant.
//   node scripts/local-db-only.mjs && <the command>
// Plain Node, no packages: it also runs in the server's image, where the dev tools are gone.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The variables Prisma would read: the process's own, else the project's .env.
 *  @param {Record<string, string | undefined>} [env] @param {string} [envFile] @returns {Record<string, string | undefined>} */
export function dbEnv(env = process.env, envFile = ".env") {
  const out = { NODE_ENV: env.NODE_ENV, DATABASE_URL: env.DATABASE_URL, DIRECT_URL: env.DIRECT_URL, I_KNOW_THIS_WIPES_THE_DATABASE: env.I_KNOW_THIS_WIPES_THE_DATABASE };
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && m[1] in out && out[m[1]] === undefined) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  return out;
}

/** Why a wipe is refused here, or null when it may run.  @param {Record<string, string | undefined>} env @returns {string | null} */
export function wipeRefusal(env) {
  if (env.I_KNOW_THIS_WIPES_THE_DATABASE === "1") return null;
  if (env.NODE_ENV === "production") return "NODE_ENV is production: this command wipes the database and is for a local copy only.";
  for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
    const url = env[name];
    if (!url) continue;
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return `${name} is not a database address this guard can read.`;
    }
    if (!LOCAL.has(host)) return `${name} points at "${host}", not at a database on this computer: this command wipes the database.`;
  }
  if (!env.DATABASE_URL) return "DATABASE_URL is not set.";
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const why = wipeRefusal(dbEnv());
  if (why) {
    console.error(`Refused: ${why}\nSet I_KNOW_THIS_WIPES_THE_DATABASE=1 only when that database is meant to be wiped.`);
    process.exit(1);
  }
}
