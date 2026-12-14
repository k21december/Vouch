import { z } from "zod";

// GoTrue hashes with bcrypt, which only reads the first 72 bytes.
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

const email = z.string({ error: "Enter your email" }).trim().toLowerCase().pipe(z.email({ error: "Enter a valid email" }));
const newPassword = z
    .string({ error: "Enter a password" })
    .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
    .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`);

export const SignUpSchema = z.object({ email, password: newPassword });
export const LoginSchema = z.object({ email, password: z.string({ error: "Enter your password" }).min(1, "Enter your password") });
export const ForgotPasswordSchema = z.object({ email });
export const ResetPasswordSchema = z
    .object({ password: newPassword, confirm: z.string({ error: "Confirm your password" }) })
    .refine((d) => d.password === d.confirm, { message: "Passwords don't match", path: ["confirm"] });

/** Email link types verifyOtp accepts. `email` is what our confirmation template sends. */
export const OtpTypeSchema = z.enum(["email", "signup", "recovery", "invite", "magiclink", "email_change"]);
