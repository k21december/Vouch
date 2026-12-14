import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LoginSchema, OtpTypeSchema, ResetPasswordSchema, SignUpSchema } from "./auth.ts";

describe("auth schemas", () => {
    it("normalises email and accepts an 8-character password", () => {
        const r = SignUpSchema.parse({ email: "  Ana@Example.COM ", password: "12345678" });
        assert.equal(r.email, "ana@example.com");
    });
    it("refuses bad email and short or over-long passwords", () => {
        assert.equal(SignUpSchema.safeParse({ email: "nope", password: "12345678" }).success, false);
        assert.equal(SignUpSchema.safeParse({ email: "a@b.co", password: "1234567" }).success, false);
        assert.equal(SignUpSchema.safeParse({ email: "a@b.co", password: "x".repeat(73) }).success, false);
        assert.equal(LoginSchema.safeParse({ email: "a@b.co" }).success, false);
    });
    it("reset requires matching passwords", () => {
        const r = ResetPasswordSchema.safeParse({ password: "12345678", confirm: "12345679" });
        assert.equal(r.success, false);
        assert.equal(r.error?.issues[0]?.path[0], "confirm");
        assert.equal(ResetPasswordSchema.safeParse({ password: "12345678", confirm: "12345678" }).success, true);
    });
    it("only known OTP types", () => {
        assert.equal(OtpTypeSchema.safeParse("recovery").success, true);
        assert.equal(OtpTypeSchema.safeParse("sms").success, false);
    });
});
