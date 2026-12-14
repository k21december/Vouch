// Writes the local stack's secrets to the file given as argv[2] (.env.e2e).
// HS256 JWTs signed with a random secret, the same shape Supabase issues for
// its legacy anon/service_role keys. node:crypto only, no dependency.
import { createHmac, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const out = process.argv[2];
if (!out) throw new Error("usage: gen-env.mjs <output file>");

const b64url = (v) => Buffer.from(v).toString("base64url");
function signJwt(payload, secret) {
  const body = `${b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

const secret = randomBytes(32).toString("hex");
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 10 * 365 * 24 * 3600;
const key = (role) => signJwt({ iss: "supabase", role, iat, exp }, secret);

const env = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: key("anon"),
  SUPABASE_SERVICE_ROLE_KEY: key("service_role"),
  SUPABASE_JWT_SECRET: secret,
  SEED_SECRET: randomBytes(16).toString("hex"),
  DEMO_USER_PASSWORD: randomBytes(12).toString("base64url"),
  APP_URL: "http://localhost:3100",
  MAILPIT_URL: "http://127.0.0.1:54324",
};
writeFileSync(out, Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log(`wrote ${out}`);
