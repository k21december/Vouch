// Column lists getDeck()/swipe() read with the signed-in user's client.
// tests/db/50_deck_queries.sql runs these exact lists as an authenticated user
// to prove the 0006 column grants allow them; deck.test.ts fails if the SQL
// file and these strings stop matching. Change both together.
// No email/phone here: authenticated has no SELECT on them.

export const PROFILE_COLUMNS =
    "id, role, full_name, first_name, last_name, headline, company, settings, created_at";

export const CANDIDATE_COLUMNS =
    "user_id, seniority, skills, domains, intent_role, intent_role_custom, impact_score, years_working";

export const REFERRER_COLUMNS =
    "user_id, company, job_title, seniority, refer_roles, prefer_skills, prefer_domains";

export const JOB_COLUMNS = "referrer_id, title, company";
