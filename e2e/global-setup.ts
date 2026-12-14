// Runs once per `playwright test`, after the webServer is up. Brings the stack
// up (no-op if running), wipes app data and auth users, empties Mailpit, then
// seeds the demo people through the app's own POST /api/seed.
import { execFileSync } from "node:child_process";
import { env, MAILPIT } from "./fixtures";

// Every public table plus auth.users (cascades to sessions, identities, ...).
const RESET_SQL = `
do $$
declare tables text;
begin
  select string_agg(format('public.%I', tablename), ', ') into tables from pg_tables where schemaname = 'public';
  execute 'truncate ' || tables || ', auth.users restart identity cascade';
end $$;`;

export default async function globalSetup() {
    execFileSync("bash", ["scripts/local-stack.sh", "up"], { stdio: "inherit" });
    execFileSync("psql", ["-X", "-q", "-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", RESET_SQL], {
        stdio: "inherit",
        env: { ...process.env, PGOPTIONS: "-c client_min_messages=warning" },
    });
    const mail = await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
    if (!mail.ok) throw new Error(`mailpit reset: ${mail.status}`);
    const seed = await fetch("http://localhost:3100/api/seed", { method: "POST", headers: { "x-seed-secret": env("SEED_SECRET") } });
    if (!seed.ok) throw new Error(`seed: ${seed.status} ${await seed.text()}`);
}
