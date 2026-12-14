import { AuthCard, authButton, Field, one, type SearchParams } from "@/components/auth/AuthCard";
import { PASSWORD_MIN } from "@/lib/validation/auth";

// Reached from the recovery email via /auth/confirm, which signs the user in.
// The proxy sends visitors without a session to /login first.
const ERRORS: Record<string, string> = {
    password: `Use a password of at least ${PASSWORD_MIN} characters.`,
    mismatch: "The two passwords don't match.",
    same: "Choose a password different from your current one.",
    failed: "Could not update your password right now. Try again.",
};

export default async function ResetPasswordPage({ searchParams }: { searchParams: SearchParams }) {
    const sp = await searchParams;
    return (
        <AuthCard title="Choose a new password" error={ERRORS[one(sp.error) ?? ""]}>
            <form method="post" action="/auth/reset-password" className="flex flex-col gap-4">
                <Field label="New password" type="password" name="password" autoComplete="new-password" minLength={PASSWORD_MIN} required />
                <Field label="Confirm new password" type="password" name="confirm" autoComplete="new-password" minLength={PASSWORD_MIN} required />
                <button type="submit" className={authButton}>Update password</button>
            </form>
        </AuthCard>
    );
}
