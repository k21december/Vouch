import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { seedDemoData } from "@/lib/seed/seed";
import { getAdminClient } from "@/lib/supabase/admin";

function secretsMatch(provided: string, expected: string): boolean {
    const left = Buffer.from(provided);
    const right = Buffer.from(expected);
    if (left.length !== right.length) {
        timingSafeEqual(left, left);
        return false;
    }
    return timingSafeEqual(left, right);
}

export async function POST(request: NextRequest) {
    const expected = process.env.SEED_SECRET?.trim() ?? "";
    const provided = request.headers.get("x-seed-secret") ?? "";

    if (!expected) {
        return NextResponse.json({ error: "Seed endpoint is disabled." }, { status: 503 });
    }

    if (!provided || !secretsMatch(provided, expected)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // The only input is the secret header, checked above. No body is read.
    try {
        const result = await seedDemoData(getAdminClient(), process.env.DEMO_USER_PASSWORD ?? "");
        return NextResponse.json(result, { status: result.ok ? 200 : 500 });
    } catch (err) {
        console.error("[seed] failed", err instanceof Error ? err.message : err);
        return NextResponse.json({ ok: false, error: "Seeding failed; see the server log" }, { status: 500 });
    }
}
