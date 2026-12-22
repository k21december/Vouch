// Runs once per `playwright test`, after the webServer is up. Brings the stack
// up (no-op if running), wipes app data and auth users, empties Mailpit, then
// seeds the demo people through the app's own POST /api/seed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { env, MAILPIT } from "./fixtures";

// Every public table plus auth.users (cascades to sessions, identities, ...).
const RESET_SQL = `
do $$
declare tables text;
begin
  select string_agg(format('public.%I', tablename), ', ') into tables from pg_tables where schemaname = 'public';
  execute 'truncate ' || tables || ', auth.users restart identity cascade';
end $$;`;

async function seed(): Promise<void> {
    // The app can still be warming up its route handlers; retry 5xx/network errors briefly, never 401.
    let last = "";
    for (let attempt = 1; attempt <= 10; attempt++) {
        try {
            const res = await fetch("http://localhost:3100/api/seed", { method: "POST", headers: { "x-seed-secret": env("SEED_SECRET") } });
            const body = await res.text();
            console.log(`[globalSetup] seed attempt ${attempt}: ${res.status} ${body}`);
            if (res.ok) return;
            last = `${res.status} ${body}`;
            if (res.status < 500) break;
        } catch (err) {
            last = String(err);
            console.log(`[globalSetup] seed attempt ${attempt}: ${last}`);
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`seed: ${last}`);
}

export default async function globalSetup() {
    execFileSync("bash", ["scripts/local-stack.sh", "up"], { stdio: "inherit" });
    // .env.e2e wins over the caller's shell, the same order e2e-server.sh uses (`source .env.e2e`).
    // Otherwise an exported SEED_SECRET or Supabase key in the shell makes the tests and the
    // server disagree (seed 401). Workers inherit process.env set here.
    Object.assign(process.env, parseEnv(readFileSync(".env.e2e", "utf8")));
    execFileSync("psql", ["-X", "-q", "-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", RESET_SQL], {
        stdio: "inherit",
        env: { ...process.env, PGOPTIONS: "-c client_min_messages=warning" },
    });
    const mail = await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
    if (!mail.ok) throw new Error(`mailpit reset: ${mail.status}`);
    await seed();
}
