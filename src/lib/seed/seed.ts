import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

// No "server-only" import: the caller passes the service-role client in, so
// this file holds no secrets and seed.test.ts can run it against a fake.

const SKILLS = ["React", "Node", "Python", "SQL", "Finance", "ML", "Security", "Product", "Systems", "Data"];
const DOMAINS = ["Fintech", "Healthtech", "AI", "SaaS", "Defense", "Consumer"];
const ROLES = ["SWE", "Data", "Product", "Finance", "Security"];
const SENIORITIES = ["junior", "mid", "senior", "staff", "principal"];
const COMPANIES = [
    "Stripe", "Plaid", "Brex", "Ramp", "Affirm",
    "Oscar Health", "Tempus", "Flatiron", "Cityblock", "Noom",
    "OpenAI", "Anthropic", "Cohere", "Databricks", "Scale AI",
    "Figma", "Notion", "Linear", "Vercel", "Supabase",
    "Palantir", "Anduril", "Shield AI", "SpaceX", "Lockheed",
    "Meta", "Apple", "Netflix", "Spotify", "Snap",
];

const FIRST_NAMES = [
    "Alex", "Jordan", "Taylor", "Morgan", "Casey",
    "Riley", "Avery", "Quinn", "Drew", "Sage",
    "Finley", "Harper", "Rowan", "Cameron", "Logan",
    "Emery", "Reese", "Phoenix", "Dakota", "Skyler",
    "Blake", "Hayden", "Kendall", "Lane", "Parker",
    "Shay", "Ellis", "Tatum", "Rory", "Kai",
    "Ari", "Jaden", "Milan", "Rio", "Zion",
    "Nova", "Wren", "Sterling", "Hollis", "Lennox",
    "Sasha", "Noel", "Eden", "Marlowe", "Briar",
    "Oakley", "Jules", "Indigo", "Ashton", "Peyton",
    "Bay", "Fern", "Haven", "Lark", "Reign",
    "Sol", "Toby", "Vale", "Cleo", "Darian",
    "Echo", "Gray", "Ira", "Jesse", "Kit",
    "Lake", "Mika", "Nyx", "Ori", "Pax",
    "Ren", "Sky", "True", "Uma", "Vox",
    "West", "Xan", "Yael", "Zara", "Ames",
    "Birch", "Cedar", "Dale", "Elm", "Frost",
    "Glen", "Haze", "Ivy", "Jade", "Knox",
    "Lux", "Moss", "Neve", "Oak", "Pine",
    "Rain", "Slate", "Tide", "Umber", "Vine",
    "Wynn", "Yarrow", "Zenith", "Alba", "Beau",
    "Coral", "Dew", "Ember", "Flint", "Gem",
    "Heath", "Isle", "Joy", "Kale", "Lyric",
    "Maple", "North", "Onyx", "Pearl", "Quill",
    "Reed", "Snow", "Thyme", "Umber", "Vere",
    "Wilde", "Xyla", "Yew", "Zephyr", "Aster",
    "Brook", "Cliff", "Dove", "Ever", "Flame",
    "Grove", "Hart", "Iron", "Jet", "Key",
];
const LAST_NAMES = [
    "Chen", "Patel", "Kim", "Nakamura", "Singh",
    "Rodriguez", "Williams", "Johnson", "Li", "Zhang",
    "Park", "Ahmad", "Okafor", "Andersen", "Moreau",
    "Volkov", "Sato", "Meyer", "Costa", "Erikson",
    "Rivera", "Murphy", "Becker", "Santos", "Laurent",
    "Gupta", "Yamada", "Fischer", "Alves", "Bergman",
];

function pick<T>(arr: T[], index: number): T {
    return arr[index % arr.length];
}

function pickSlice<T>(arr: T[], start: number, count: number): T[] {
    const result: T[] = [];
    for (let i = 0; i < count; i++) result.push(arr[(start + i) % arr.length]);
    return [...new Set(result)];
}

export const REFERRER_COUNT = 30;
export const CANDIDATE_COUNT = 120;
const email = (role: string, i: number) => `${role}_${i}@vouch-demo.test`;

type Admin = SupabaseClient<Database>;
type ProfileRow = Database["public"]["Tables"]["profiles"]["Insert"];
type ReferrerRow = Database["public"]["Tables"]["referrer_profiles"]["Insert"];
type CandidateRow = Database["public"]["Tables"]["candidate_profiles"]["Insert"];
type Person = { email: string; role: "candidate" | "referrer"; first: string; last: string; company?: string };

export type SeedResult =
    | { ok: true; usersCreated: number; usersExisting: number; referrers: number; candidates: number }
    | { ok: false; error: string };

/** Deterministic demo data: the same index always produces the same person. */
function plan() {
    const people: Person[] = [];
    const referrers: Omit<ReferrerRow, "user_id">[] = [];
    for (let i = 0; i < REFERRER_COUNT; i++) {
        const company = pick(COMPANIES, i);
        people.push({ email: email("referrer", i), role: "referrer", first: pick(FIRST_NAMES, i + 80), last: pick(LAST_NAMES, i), company });
        referrers.push({
            company,
            job_title: pick(["Engineering Manager", "Staff Engineer", "Tech Lead", "VP Engineering", "Director"], i),
            seniority: pick(SENIORITIES.slice(2), i),
            refer_roles: pickSlice(ROLES, i, 2 + (i % 3)),
            prefer_skills: pickSlice(SKILLS, i * 2, 3 + (i % 3)),
            prefer_domains: pickSlice(DOMAINS, i, 1 + (i % 3)),
        });
    }

    const candidates: Omit<CandidateRow, "user_id">[] = [];
    for (let i = 0; i < CANDIDATE_COUNT; i++) {
        people.push({ email: email("candidate", i), role: "candidate", first: pick(FIRST_NAMES, i), last: pick(LAST_NAMES, i + 5) });
        if (i < 10) {
            // Strong fits: mirror referrer i's preferences.
            const r = referrers[i];
            candidates.push({ seniority: r.seniority, skills: r.prefer_skills, domains: r.prefer_domains, intent_role: r.refer_roles?.[0] ?? "SWE", impact_score: 80 + i });
        } else if (i >= 110) {
            // Weak fits: avoid referrer k's preferences.
            const k = i - 110;
            const r = referrers[k % REFERRER_COUNT];
            const unusedSkills = SKILLS.filter((s) => !r.prefer_skills?.includes(s));
            const unusedDomains = DOMAINS.filter((d) => !r.prefer_domains?.includes(d));
            const unusedRoles = ROLES.filter((x) => !r.refer_roles?.includes(x));
            candidates.push({
                seniority: "junior",
                skills: pickSlice(unusedSkills.length ? unusedSkills : SKILLS, k, 2),
                domains: pickSlice(unusedDomains.length ? unusedDomains : DOMAINS, k, 1),
                intent_role: unusedRoles.length ? pick(unusedRoles, k) : "Finance",
                impact_score: 10 + (k % 20),
            });
        } else {
            candidates.push({
                seniority: pick(SENIORITIES, i),
                skills: pickSlice(SKILLS, i * 3, 2 + (i % 3)),
                domains: pickSlice(DOMAINS, i * 2, 1 + (i % 2)),
                intent_role: pick(ROLES, i),
                impact_score: 30 + ((i * 7) % 60),
            });
        }
    }
    return { people, referrers, candidates };
}

/** Every auth user, keyed by email. GoTrue pages admin listUsers. */
async function existingUsers(admin: Admin): Promise<Map<string, string>> {
    const byEmail = new Map<string, string>();
    const perPage = 1000;
    for (let page = 1; ; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
        if (error) throw new Error(`listUsers: ${error.message}`);
        for (const u of data.users) if (u.email) byEmail.set(u.email.toLowerCase(), u.id);
        if (data.users.length < perPage) return byEmail;
    }
}

/**
 * Idempotent: users are found by their fixed @vouch-demo.test email and only
 * missing ones are created; profiles and role rows are upserted on their
 * primary keys. A second run creates nothing. Every seeded user has finished
 * onboarding (role set and a role row), so they appear in decks. No swipes or
 * matches are created: seeded people meet through the deck like anyone else.
 */
export async function seedDemoData(admin: Admin, password: string): Promise<SeedResult> {
    if (password.trim().length < 8) {
        return { ok: false, error: "Set DEMO_USER_PASSWORD to a password of at least 8 characters before seeding." };
    }
    const { people, referrers, candidates } = plan();

    let ids = await existingUsers(admin);
    let usersCreated = 0;
    for (const p of people) {
        for (let attempt = 1; !ids.has(p.email); attempt++) {
            const { data, error } = await admin.auth.admin.createUser({
                email: p.email,
                password,
                email_confirm: true,
                user_metadata: { role: p.role, first_name: p.first, last_name: p.last },
            });
            if (data.user) {
                ids.set(p.email, data.user.id);
                usersCreated++;
                break;
            }
            // 502/503/504 or no response (auth-js AuthRetryableFetchError): GoTrue may have created the
            // user before timing out, so re-read the user list before trying again.
            const status = (error as { status?: number } | null)?.status;
            const retryable = error?.name === "AuthRetryableFetchError" || status === 0 || (status ?? 0) >= 502;
            if (!retryable || attempt >= 3) {
                return { ok: false, error: `Could not create ${p.email}: status ${status ?? "?"} ${error?.message ?? "no user returned"}` };
            }
            console.warn(`seed: create ${p.email} attempt ${attempt} got status ${status}; re-checking and retrying`);
            await new Promise((r) => setTimeout(r, 500 * attempt));
            ids = await existingUsers(admin);
        }
    }
    const idOf = (e: string) => ids.get(e)!;

    const profiles: ProfileRow[] = people.map((p) => ({
        id: idOf(p.email),
        role: p.role,
        email: p.email,
        first_name: p.first,
        last_name: p.last,
        full_name: `${p.first} ${p.last}`,
        company: p.company ?? null,
        previous_state: "onboarding_completed",
    }));
    const referrerRows: ReferrerRow[] = referrers.map((r, i) => ({ ...r, user_id: idOf(email("referrer", i)) }));
    const candidateRows: CandidateRow[] = candidates.map((c, i) => ({ ...c, user_id: idOf(email("candidate", i)) }));

    for (const [table, rows, key] of [
        ["profiles", profiles, "id"],
        ["referrer_profiles", referrerRows, "user_id"],
        ["candidate_profiles", candidateRows, "user_id"],
    ] as const) {
        const { error } = await admin.from(table).upsert(rows as never, { onConflict: key });
        if (error) return { ok: false, error: `Could not upsert ${table}: ${error.message}` };
    }

    return {
        ok: true,
        usersCreated,
        usersExisting: people.length - usersCreated,
        referrers: referrerRows.length,
        candidates: candidateRows.length,
    };
}
