// Stand-in for Supabase's Kong gateway on 127.0.0.1:54321, node:http only.
//   /auth/v1/*  -> GoTrue     (prefix stripped, like Kong)
//   /rest/v1/*  -> PostgREST  (prefix stripped)
//   /email/*    -> supabase/templates/*.html, fetched by GoTrue to render mail
// Like Kong's key-auth plugin, every API request must carry the anon or
// service_role key in the `apikey` header (or ?apikey=); only the browser
// redirect endpoints GoTrue exposes are open. Headers (apikey, Authorization)
// pass through unchanged so PostgREST and GoTrue see the caller's JWT.
// Realtime and Storage are not proxied: those servers don't run locally.
import { createServer, request } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const { ANON_KEY, SERVICE_ROLE_KEY, GOTRUE_PORT, POSTGREST_PORT, TEMPLATES_DIR } = process.env;
const PORT = Number(process.env.GATEWAY_PORT ?? 54321);
if (!ANON_KEY || !SERVICE_ROLE_KEY || !GOTRUE_PORT || !POSTGREST_PORT || !TEMPLATES_DIR) {
  console.error("gateway: ANON_KEY, SERVICE_ROLE_KEY, GOTRUE_PORT, POSTGREST_PORT, TEMPLATES_DIR are required");
  process.exit(1);
}
const ROUTES = { "/auth/v1": Number(GOTRUE_PORT), "/rest/v1": Number(POSTGREST_PORT) };
const OPEN_AUTH = new Set(["/verify", "/callback", "/authorize"]); // Kong's auth-v1-open routes
const KEYS = new Set([ANON_KEY, SERVICE_ROLE_KEY]);

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://gateway");

  const tpl = url.pathname.match(/^\/email\/([a-z_]+\.html)$/);
  if (tpl && req.method === "GET") {
    try {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(await readFile(join(TEMPLATES_DIR, tpl[1])));
    } catch {
      return send(res, 404, { message: "no such template" });
    }
  }

  const prefix = Object.keys(ROUTES).find((p) => url.pathname === p || url.pathname.startsWith(p + "/"));
  if (!prefix) return send(res, 404, { message: "no route matched" });
  const rest = url.pathname.slice(prefix.length) || "/";

  const open = prefix === "/auth/v1" && OPEN_AUTH.has(rest);
  const key = req.headers.apikey ?? url.searchParams.get("apikey");
  if (!open && !KEYS.has(key)) return send(res, 401, { message: "Invalid API key" });

  const upstream = request(
    { host: "127.0.0.1", port: ROUTES[prefix], method: req.method, path: rest + url.search, headers: req.headers },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", (err) => {
    console.error(`gateway: ${prefix} upstream error: ${err.message}`);
    if (!res.headersSent) send(res, 502, { message: "upstream unavailable" });
    else res.destroy();
  });
  req.pipe(upstream);
}).listen(PORT, "127.0.0.1", () => console.log(`gateway listening on 127.0.0.1:${PORT}`));
