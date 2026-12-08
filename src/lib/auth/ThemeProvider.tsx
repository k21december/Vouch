"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { DEFAULT_ROLE, Role, Theme, Permission, hasPermission } from "./role";
import { createClient } from "@/lib/supabase/client";

const AUTH_ROUTES = ["/login", "/signup", "/onboarding"];

interface SplashState {
    open: boolean;
    theme: Theme;
}

interface ThemeContextValue {
    role: Role;
    theme: Theme;
    can: (perm: Permission) => boolean;
    splashState: SplashState;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const isAuthRoute = AUTH_ROUTES.some((route) => pathname?.startsWith(route));

    const [authenticated, setAuthenticated] = useState(false);
    const [role, setRoleState] = useState<Role>(DEFAULT_ROLE);
    const [splashState] = useState<SplashState>({ open: false, theme: "navy" });

    const theme: Theme = useMemo(() => {
        if (isAuthRoute || !authenticated) return "navy";
        return role;
    }, [authenticated, role, isAuthRoute]);

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        document.body.dataset.theme = theme;
    }, [theme]);

    useEffect(() => {
        let supabase: ReturnType<typeof createClient>;
        try {
            supabase = createClient();
        } catch {
            return;
        }

        let mounted = true;

        async function syncAuth() {
            let user: { id: string } | null = null;
            try {
                const result = await supabase.auth.getUser();
                user = result.data.user;
            } catch {
                if (mounted) {
                    setAuthenticated(false);
                    setRoleState(DEFAULT_ROLE);
                }
                return;
            }
            if (!mounted) return;

            if (!user) {
                setAuthenticated(false);
                setRoleState(DEFAULT_ROLE);
                return;
            }

            setAuthenticated(true);
            const { data } = await supabase
                .from("profiles")
                .select("role")
                .eq("id", user.id)
                .maybeSingle();

            if (mounted && data?.role) {
                setRoleState(data.role as Role);
            }
        }

        syncAuth();

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "SIGNED_OUT") {
                syncAuth();
            }
        });

        return () => {
            mounted = false;
            subscription.unsubscribe();
        };
    }, []);

    const can = useMemo(
        () => (perm: Permission) => hasPermission(role, perm),
        [role]
    );

    return (
        <ThemeContext.Provider value={{ role, theme, can, splashState }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) {
        throw new Error("useTheme must be used within ThemeProvider");
    }
    return context;
}
