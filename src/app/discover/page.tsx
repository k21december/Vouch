import { redirectForRole } from "@/lib/auth/redirectForRole";

export default function Page() {
    return redirectForRole({
        candidate: "/candidate/discover",
        referrer: "/referrer/dashboard",
    });
}
