import { z } from "zod";
import { commaList, optionalText, optionalUrl, text } from "./common.ts";

export const OnboardingSchema = z.object({
    role: z.enum(["candidate", "referrer"], { error: "Choose candidate or referrer" }),
    fullName: text("Name", 2, 100),
    portfolio: optionalUrl("Portfolio URL"),
    phone: optionalText("Phone", 30)
        .transform((v) => v.replace(/\D/g, ""))
        .refine((v) => v === "" || (v.length >= 7 && v.length <= 15), "Phone must be 7 to 15 digits"),
});

export const CandidateProfileSchema = z
    .object({
        yearsWorking: z.coerce
            .number({ error: "Years working must be a number" })
            .int("Years working must be a whole number")
            .min(0, "Years working can't be negative")
            .max(40, "Years working must be 40 or less"),
        skills: commaList("Skills"),
        domains: commaList("Domains"),
        intentRole: text("Role", 1, 60),
        intentRoleCustom: optionalText("Custom role", 60),
    })
    .refine((d) => d.intentRole !== "Other" || d.intentRoleCustom.length >= 2, {
        message: "Please specify your role",
        path: ["intentRoleCustom"],
    });

export const ReferrerProfileSchema = z.object({
    company: text("Company", 1, 100),
    jobTitle: text("Job title", 1, 100),
    seniority: z.enum(["junior", "mid", "senior", "staff", "principal"], { error: "Choose a seniority level" }),
    referRoles: commaList("Roles"),
    preferSkills: commaList("Skills"),
    preferDomains: commaList("Domains"),
});

export const MAX_PORTFOLIO_BYTES = 10 * 1024 * 1024;

export const PortfolioFileSchema = z
    .instanceof(File, { error: "No file provided" })
    .refine((f) => f.size > 0, "No file provided")
    .refine((f) => f.type === "application/pdf", "Only PDF files are accepted")
    .refine((f) => f.size <= MAX_PORTFOLIO_BYTES, "File must be under 10 MB")
    .refine((f) => f.name.length <= 200, "File name is too long");
