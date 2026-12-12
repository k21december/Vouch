import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
    const supabase = await createServerSupabase();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
        return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const candidateId = request.nextUrl.searchParams.get("candidateId") ?? user.id;

    const { data: cp } = await supabase
        .from("candidate_profiles")
        .select("portfolio_path, portfolio_url")
        .eq("user_id", candidateId)
        .maybeSingle();

    if (!cp) {
        return new NextResponse("Portfolio is not available", { status: 404 });
    }

    if (!cp.portfolio_path) {
        if (cp.portfolio_url && /^https?:\/\//.test(cp.portfolio_url)) {
            return NextResponse.redirect(cp.portfolio_url);
        }
        return new NextResponse("No portfolio uploaded", { status: 404 });
    }

    const { data, error } = await supabase.storage
        .from("portfolios")
        .createSignedUrl(cp.portfolio_path, 3600);

    if (error || !data?.signedUrl) {
        return new NextResponse("Portfolio is not available", { status: 404 });
    }

    return NextResponse.redirect(data.signedUrl);
}
