import { redirectForRole } from "@/lib/auth/redirectForRole";

export default function Page() {
    return redirectForRole({
        candidate: "/candidate/matches",
        referrer: "/referrer/dashboard",
    });
}
