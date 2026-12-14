import { AuthCard, authButton, authLink, Field, one, type SearchParams } from "@/components/auth/AuthCard";

// Fixed messages keyed by code: nothing from the URL is echoed onto the page.
const ERRORS: Record<string, string> = {
    input: "Enter your email and password.",
    invalid: "Wrong email or password.",
    unconfirmed: "Confirm your email first. Open the link we sent when you signed up, then sign in.",
    link: "That link is invalid or has expired. Request a new one.",
    failed: "Could not sign in right now. Try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
    const sp = await searchParams;
    return (
        <AuthCard
            title="Welcome back"
            subtitle="Sign in to continue to Vouch"
            error={ERRORS[one(sp.error) ?? ""]}
            footer={<>No account? <a href="/signup" className={authLink}>Create one →</a></>}
        >
            <form method="post" action="/auth/login" className="flex flex-col gap-4">
                <input type="hidden" name="next" value={one(sp.next) ?? ""} />
                <Field label="Email" type="email" name="email" autoComplete="email" required />
                <Field label="Password" type="password" name="password" autoComplete="current-password" required />
                <button type="submit" className={authButton}>Sign in</button>
            </form>
            <p className="mt-4 text-center text-sm">
                <a href="/forgot-password" className={authLink}>Forgot your password?</a>
            </p>
        </AuthCard>
    );
}
