// Shared helpers for the integration suite. Expects the local stack up
// (scripts/local-stack.sh up) and the app on APP_URL; env comes from .env.e2e.
function env(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set; run with .env.e2e (npm run test:integration)`);
    return value;
}

export const API = env("NEXT_PUBLIC_SUPABASE_URL");
export const ANON = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
export const SERVICE = env("SUPABASE_SERVICE_ROLE_KEY");
export const APP = process.env.APP_URL ?? "http://localhost:3100";
export const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

export const uniqueEmail = (tag: string) =>
    `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

/** POST JSON to GoTrue through the gateway. */
export function gotrue(path: string, body: unknown, key = ANON) {
    return fetch(`${API}/auth/v1${path}`, {
        method: "POST",
        headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}

export const passwordLogin = (email: string, password: string) =>
    gotrue("/token?grant_type=password", { email, password });

/** A confirmed user, created with the admin API (service role). */
export async function confirmedUser(tag: string, password: string) {
    const email = uniqueEmail(tag);
    const res = await gotrue("/admin/users", { email, password, email_confirm: true }, SERVICE);
    if (res.status !== 200) throw new Error(`admin create user: ${res.status} ${await res.text()}`);
    return email;
}

type MailSummary = { ID: string; Subject: string };

export async function mailsTo(email: string): Promise<MailSummary[]> {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    if (!res.ok) throw new Error(`mailpit search: ${res.status}`);
    return ((await res.json()) as { messages: MailSummary[] }).messages;
}

/** Poll Mailpit for the newest mail to `email` and return its /auth/confirm link. */
export async function confirmLink(email: string, subject: RegExp): Promise<string> {
    for (let i = 0; i < 50; i++) {
        const mail = (await mailsTo(email)).find((m) => subject.test(m.Subject));
        if (mail) {
            const message = (await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}`)).json()) as { HTML: string };
            const href = message.HTML.match(/href="([^"]*\/auth\/confirm\?[^"]*)"/)?.[1];
            if (!href) throw new Error(`no /auth/confirm link in mail: ${message.HTML}`);
            return href.replaceAll("&amp;", "&");
        }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`no mail matching ${subject} for ${email}`);
}

/** POST a form to the app like a browser without JS would; redirects are not followed. */
export function postForm(path: string, fields: Record<string, string>, cookie = "", headers: Record<string, string> = {}) {
    return fetch(APP + path, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}), ...headers },
        body: new URLSearchParams(fields),
    });
}

/** Cookies a response sets, as a Cookie header. Deleted (empty) cookies are dropped. */
export function cookiesFrom(res: Response): string {
    return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .filter((c) => !c.endsWith("="))
        .join("; ");
}

/** Path + query of a redirect's Location. */
export function location(res: Response): string {
    const url = new URL(res.headers.get("location") ?? "", APP);
    return url.pathname + url.search;
}
