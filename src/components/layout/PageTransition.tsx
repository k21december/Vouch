"use client";

import { useTheme } from "@/lib/auth/ThemeProvider";
import { usePathname } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { VouchWordmark } from "@/components/ui/VouchWordmark";


export default function PageTransition({
    children,
}: {
    children: React.ReactNode;
}) {
    const { role } = useTheme();
    const pathname = usePathname();
    const [isTransitioning, setIsTransitioning] = useState(false);
    const transitionAccent = role === "referrer" ? "--accent-teal" : "--accent-indigo";
    const prevPath = useRef(pathname);

    useEffect(() => {
        const isHomeNav = pathname === "/" && prevPath.current !== "/";
        const isDiscoverNav = pathname === "/candidate/discover" && prevPath.current === "/";
        prevPath.current = pathname;

        if (!isHomeNav && !isDiscoverNav) return;

        const start = window.setTimeout(() => setIsTransitioning(true), 0);
        const end = window.setTimeout(() => setIsTransitioning(false), 450);
        return () => {
            window.clearTimeout(start);
            window.clearTimeout(end);
        };
    }, [pathname]);

    return (
        <>
            {/* Overlay */}
            {isTransitioning && (
                <div className="fixed inset-0 z-[100] pointer-events-none flex items-center justify-center">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-[#121212]"
                        style={{
                            animation: "fade-in-out 450ms cubic-bezier(0.2, 0.8, 0.2, 1) forwards"
                        }}
                    >
                        {/* Dynamic Aura in Overlay - Current Role Based */}
                        <div
                            className="absolute inset-0"
                            style={{
                                background: `radial-gradient(circle at center, rgba(var(${transitionAccent}), 0.25), transparent 60%)`
                            }}
                        />
                    </div>

                    {/* Logo - Dynamic Color - Current Role Based */}
                    <div
                        className="relative z-10"
                        style={{
                            color: `rgb(var(${transitionAccent}))`,
                            animation: "logo-scale 450ms cubic-bezier(0.2, 0.8, 0.2, 1) forwards"
                        }}
                    >
                        <VouchWordmark size="2xl" />
                    </div>
                </div>
            )}
            {children}
        </>
    );
}
