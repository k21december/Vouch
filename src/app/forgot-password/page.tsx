import { AuthCard, authButton, authLink, Field, one, type SearchParams } from "@/components/auth/AuthCard";

// Same wording whether or not the account exists (no account enumeration).
const SENT = "If an account exists for that email, we sent a link to reset your password. Check your inbox.";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: SearchParams }) {
    const sp = await searchParams;
    return (
        <AuthCard
            title="Reset your password"
            subtitle="We'll email you a link to choose a new one"
            error={one(sp.error) === "email" ? "Enter a valid email address." : undefined}
            notice={one(sp.sent) === "1" ? SENT : undefined}
            footer={<>Remembered it? <a href="/login" className={authLink}>Sign in →</a></>}
        >
            <form method="post" action="/auth/forgot-password" className="flex flex-col gap-4">
                <Field label="Email" type="email" name="email" autoComplete="email" required />
                <button type="submit" className={authButton}>Send reset link</button>
            </form>
        </AuthCard>
    );
}
