import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { VouchWordmark } from "@/components/ui/VouchWordmark";

// Auth pages are plain server-rendered forms that POST to /auth/* route
// handlers, so they work before (or without) client JavaScript.

export const authInput =
    "w-full px-3.5 py-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white text-[15px] outline-none transition-all duration-200 placeholder:text-white/25 focus:border-[var(--button)]/30 focus:bg-white/[0.06] focus:ring-1 focus:ring-[var(--button)]/20";
export const authButton =
    "w-full py-3 rounded-xl font-semibold text-[15px] text-white bg-[var(--button)] hover:bg-[var(--button-hover)] transition-colors";
export const authLink = "font-medium no-underline text-[rgb(var(--accent-hover))]";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
/** One query value; arrays and missing values become undefined. */
export const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export function Field({ label, ...input }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
    return (
        <label className="flex flex-col gap-1.5 text-sm text-white/60">
            {label}
            <input {...input} className={authInput} />
        </label>
    );
}

export function AuthCard({
    title,
    subtitle,
    error,
    notice,
    children,
    footer,
}: {
    title: string;
    subtitle?: string;
    error?: string;
    notice?: string;
    children?: ReactNode;
    footer?: ReactNode;
}) {
    return (
        <div className="min-h-screen flex items-center justify-center p-6">
            <div className="w-full max-w-[420px] rounded-2xl border border-white/[0.06] bg-white/[0.02] backdrop-blur-xl overflow-hidden">
                <div className="p-8 pb-6">
                    <div className="flex justify-center mb-6">
                        <div
                            className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg"
                            style={{ background: "var(--button)", boxShadow: "0 8px 24px var(--accent-glow)" }}
                        >
                            <VouchWordmark size="sm" className="text-white" style={{ fontSize: 16, letterSpacing: "-0.05em" }} />
                        </div>
                    </div>
                    <h1 className="text-[26px] font-bold text-white text-center tracking-tight mb-1">{title}</h1>
                    {subtitle && <p className="text-white/35 text-center text-sm mb-7">{subtitle}</p>}
                    {error && (
                        <div role="alert" className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-red-500/8 border border-red-500/15 text-red-400 text-sm mb-5">
                            <AlertCircle size={16} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}
                    {notice && (
                        <div role="status" className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm mb-5">
                            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
                            <span>{notice}</span>
                        </div>
                    )}
                    {children}
                </div>
                {footer && <div className="px-8 py-4 border-t border-white/[0.04] text-white/30 text-center text-sm">{footer}</div>}
            </div>
        </div>
    );
}
