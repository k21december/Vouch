import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CANDIDATE_COLUMNS, JOB_COLUMNS, PROFILE_COLUMNS, REFERRER_COLUMNS } from "./columns.ts";

// Keeps tests/db/50_deck_queries.sql honest: it must run the exact lists the app uses.
it("50_deck_queries.sql runs the same column lists getDeck uses", () => {
    const sql = readFileSync(new URL("../../../tests/db/50_deck_queries.sql", import.meta.url), "utf8");
    for (const [cols, table] of [
        [PROFILE_COLUMNS, "profiles"],
        [CANDIDATE_COLUMNS, "candidate_profiles"],
        [REFERRER_COLUMNS, "referrer_profiles"],
        [JOB_COLUMNS, "jobs"],
    ]) {
        assert.ok(sql.includes(`select ${cols} from public.${table}`), `missing: select ${cols} from public.${table}`);
        assert.doesNotMatch(cols, /\b(email|phone)\b/);
    }
});
