"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Flame, MessageCircle, User } from "lucide-react";
import { useRole } from "@/lib/auth/useRole";

export default function BottomNav() {
  const pathname = usePathname();
  const { role } = useRole();

  // Inside a chat the message input is pinned to the bottom instead.
  if (pathname.startsWith("/matches/")) return null;

  const base = role === "referrer" ? "/referrer" : "/candidate";
  const items = [
    { href: `${base}/discover`, label: "Discover", Icon: Flame },
    { href: role === "referrer" ? "/referrer/dashboard" : "/candidate/matches", label: "Matches", Icon: MessageCircle },
    { href: `${base}/profile`, label: "Profile", Icon: User },
  ];

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-black/5 pb-[env(safe-area-inset-bottom)]"
      style={{ background: "#ffffff", backdropFilter: "blur(12px)" }}
    >
      <ul className="mx-auto flex w-full max-w-md justify-around px-4 py-2">
        {items.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className="flex min-w-16 flex-col items-center gap-1 rounded-xl px-3 py-1.5 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--accent))]"
                style={{ color: active ? "rgb(var(--accent))" : "rgba(0,0,0,0.45)" }}
              >
                <Icon aria-hidden size={22} strokeWidth={active ? 2.5 : 2} />
                <span className="text-[10px] font-bold uppercase tracking-widest">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
