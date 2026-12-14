import { AuthCard, authButton, authLink, Field, one, type SearchParams } from "@/components/auth/AuthCard";
import { PASSWORD_MIN } from "@/lib/validation/auth";

const ERRORS: Record<string, string> = {
    email: "Enter a valid email address.",
    password: `Use a password of at least ${PASSWORD_MIN} characters.`,
    failed: "Could not create your account right now. Try again.",
};

export default async function SignupPage({ searchParams }: { searchParams: SearchParams }) {
    const sp = await searchParams;
    const sent = one(sp.sent) === "1";
    return (
        <AuthCard
            title={sent ? "Check your email" : "Create your account"}
            subtitle={sent ? undefined : "Join Vouch and get matched"}
            error={ERRORS[one(sp.error) ?? ""]}
            notice={sent ? "We sent you a link to confirm your email. Open it to finish signing up." : undefined}
            footer={<>Already have an account? <a href="/login" className={authLink}>Sign in →</a></>}
        >
            {!sent && (
                <form method="post" action="/auth/signup" className="flex flex-col gap-4">
                    <Field label="Email" type="email" name="email" autoComplete="email" required />
                    <Field
                        label={`Password (at least ${PASSWORD_MIN} characters)`}
                        type="password"
                        name="password"
                        autoComplete="new-password"
                        minLength={PASSWORD_MIN}
                        required
                    />
                    <button type="submit" className={authButton}>Create account</button>
                </form>
            )}
        </AuthCard>
    );
}
