"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { getProfileSuggestions } from "@/lib/ai/actions";

/** "Suggest improvements" for either profile form. Reads the saved profile on the server. */
export default function ProfileSuggestions() {
    const [items, setItems] = useState<string[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function load() {
        setLoading(true);
        setError(null);
        try {
            const result = await getProfileSuggestions();
            if ("error" in result) setError(result.error);
            else setItems(result.suggestions);
        } catch {
            setError("Could not load suggestions");
        } finally {
            setLoading(false);
        }
    }

    return (
        <section className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4" aria-live="polite">
            <button
                type="button"
                onClick={load}
                disabled={loading}
                className="flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white/80 hover:bg-white/5 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
                <Sparkles aria-hidden size={16} />
                {loading ? "Thinking…" : "Suggest improvements"}
            </button>
            <p className="mt-2 text-xs text-white/40">Based on your last saved profile.</p>
            {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
            {items && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-white/70">
                    {items.length ? items.map((s) => <li key={s}>{s}</li>) : <li>Looks good. Nothing obvious to add.</li>}
                </ul>
            )}
        </section>
    );
}
