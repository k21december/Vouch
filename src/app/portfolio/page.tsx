import { redirectForRole } from "@/lib/auth/redirectForRole";

export default function Page() {
    return redirectForRole({
        candidate: "/candidate/profile",
        referrer: "/referrer/dashboard",
    });
}
