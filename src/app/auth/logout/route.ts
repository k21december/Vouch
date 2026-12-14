import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { crossSiteRefused, isSameOrigin, seeOther } from "@/lib/auth/form";

// POST only: a GET logout could be triggered by any page with <img src="/logout">.
// Next answers GET with 405 because no GET handler is exported.
export async function POST(request: NextRequest) {
    if (!isSameOrigin(request)) return crossSiteRefused();
    const supabase = await createServerSupabase();
    await supabase.auth.signOut();
    return seeOther(request, "/login");
}
