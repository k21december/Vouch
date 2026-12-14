import { z } from "zod";

/** What every server action returns when it refuses input or a write fails. */
export type Fail = { ok: false; error: string };

export const fail = (error: string): Fail => ({ ok: false, error });

/** Parse untrusted input; on failure return the first issue as a user-facing message. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.output<S> } | Fail {
    const result = schema.safeParse(input);
    if (result.success) return { ok: true, data: result.data };
    return fail(result.error.issues[0]?.message ?? "Invalid input");
}

/** FormData -> plain object of its string fields. Files are dropped; pick them up separately. */
export function formFields(formData: FormData): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of formData.entries()) if (typeof value === "string") out[key] = value;
    return out;
}

export const uuid = (what: string) => z.uuid({ error: `Invalid ${what}` });

/** Required single-line text, trimmed. Stored and rendered as plain text, never HTML. */
export const text = (label: string, min: number, max: number) =>
    z
        .string({ error: `${label} is required` })
        .trim()
        .min(min, min <= 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
        .max(max, `${label} must be at most ${max} characters`);

/** Optional text: missing or blank becomes "". */
export const optionalText = (label: string, max: number) =>
    z
        .string({ error: `${label} must be text` })
        .trim()
        .max(max, `${label} must be at most ${max} characters`)
        .default("");

/** "a, b, a" -> ["a", "b"]. Up to 25 items of up to 60 characters. */
export const commaList = (label: string) =>
    z
        .string({ error: `${label} must be text` })
        .max(2000, `${label} is too long`)
        .default("")
        .transform((raw) => [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))])
        .pipe(
            z
                .array(z.string().max(60, `Each ${label.toLowerCase()} item must be at most 60 characters`))
                .max(25, `${label}: at most 25 items`)
        );

/** Empty, or an http(s) URL. */
export const optionalUrl = (label: string) =>
    optionalText(label, 500).refine(
        (v) => v === "" || /^https?:\/\/\S+$/i.test(v),
        `${label} must start with http:// or https://`
    );
