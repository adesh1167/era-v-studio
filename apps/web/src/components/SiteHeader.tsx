"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Clapperboard, Coins, LogOut, Menu, ShieldCheck, X } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/studio", label: "Studio" },
  { href: "/gallery", label: "Media Vault" },
  { href: "/pricing", label: "Credits" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { user, profile, adminRole, loading, signOutUser } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems =
    !loading && user && adminRole
      ? [...NAV_ITEMS, { href: "/admin", label: "Admin" }]
      : NAV_ITEMS;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="group flex min-w-0 items-center gap-2.5 text-foreground transition-opacity hover:opacity-90 sm:gap-3"
        >
          <span className="hud-glow-card flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary-soft/40 bg-gradient-to-br from-gradient-from/25 via-surface to-gradient-to/25">
            <Clapperboard
              className="h-4 w-4 text-primary transition-transform group-hover:scale-105"
              aria-hidden="true"
            />
          </span>
          <div className="flex min-w-0 flex-col leading-none">
            <span className="font-display truncate text-xl tracking-wider text-foreground">
              ERA V <span className="text-primary">STUDIO</span>
            </span>
            <span className="truncate font-mono text-[9px] tracking-[0.2em] text-muted uppercase">
              Farewell Tribute Launcher
            </span>
          </div>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 rounded-xl border border-white/10 bg-surface/80 p-1 md:flex"
        >
          {navItems.map((item) => {
            const active =
              pathname === item.href ||
              (item.href === "/admin" && Boolean(pathname?.startsWith("/admin/")));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold tracking-wide uppercase transition-colors ${
                  active
                    ? "text-primary-light"
                    : "text-muted-soft hover:text-foreground"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="header-nav-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-lg border border-primary-soft/35 bg-gradient-to-r from-gradient-from/15 to-gradient-to/15"
                  />
                ) : null}
                {item.href === "/admin" ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                ) : null}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {!loading && user ? (
            <>
              <ButtonLink
                href="/pricing"
                variant="accent-outline"
                size="xs"
                className="min-h-8 shrink-0 whitespace-nowrap font-mono font-semibold"
              >
                <span>{profile?.credits ?? 0}CR</span>
                <Coins
                  className="h-3.5 w-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
              </ButtonLink>
              <ButtonLink
                href="/studio"
                variant="primary"
                size="xs"
                className="hidden min-h-8 shrink-0 whitespace-nowrap px-3.5 py-2 md:inline-flex"
              >
                Launch Studio
              </ButtonLink>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void signOutUser()}
                aria-label="Sign out"
                className="hidden min-h-8 shrink-0 px-2.5 py-2 font-medium normal-case md:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">Sign out</span>
              </Button>
            </>
          ) : (
            <>
              <ButtonLink
                href="/login"
                variant="ghost"
                size="xs"
                className="hidden px-3 py-2 font-semibold sm:inline-flex"
              >
                Log in
              </ButtonLink>
              <ButtonLink
                href="/signup"
                variant="primary"
                size="xs"
                className="min-h-8 px-4 py-2 whitespace-nowrap"
              >
                Studio
              </ButtonLink>
            </>
          )}

          <Button
            variant="secondary"
            size="icon"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="text-muted-soft md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {mobileOpen ? (
          <motion.nav
            aria-label="Mobile navigation"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-white/10 bg-background-alt md:hidden"
          >
            <div className="flex flex-col gap-1 px-4 py-3">
              {navItems.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href === "/admin" &&
                    Boolean(pathname?.startsWith("/admin/")));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold tracking-wider uppercase ${
                      active
                        ? "border border-primary-soft/35 bg-primary/10 text-primary-light"
                        : "text-muted-soft hover:bg-white/5 hover:text-foreground"
                    }`}
                  >
                    {item.href === "/admin" ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    ) : null}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              {!loading && user ? (
                <div className="mt-1 border-t border-white/10 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void signOutUser();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-semibold tracking-wider text-muted-soft uppercase hover:bg-white/5 hover:text-foreground"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              ) : null}
              {!loading && !user ? (
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-xs font-semibold tracking-wider text-muted-soft uppercase hover:bg-white/5 hover:text-foreground"
                >
                  Log in
                </Link>
              ) : null}
            </div>
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
