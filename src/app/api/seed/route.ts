import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { seedDemoData } from "@/lib/seed/seedDemoData";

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

    try {
        const result = await seedDemoData();
        return NextResponse.json(result, { status: 200 });
    } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown error";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
