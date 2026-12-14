import { uuid } from "./common.ts";

/** AI actions that take a match. */
export const MatchIdSchema = uuid("match");

/** /api/portfolio/signed-url?candidateId=… (defaults to the caller). */
export const CandidateIdSchema = uuid("candidate").optional();
