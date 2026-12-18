"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertOctagon,
  ArrowLeft,
  FileClock,
  Headset,
  Layers,
  Loader2,
  ShieldAlert,
  Users,
} from "lucide-react";
import { Alert, Badge, ButtonLink, Card } from "@/components/ui";
import { useAuth } from "@/components/AuthProvider";
import { useAdmin } from "./AdminContext";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Activity;
  visible: boolean;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const { admin, loading, error, errorStatus } = useAdmin();

  if (loading) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-6xl items-center justify-center px-4 py-16">
        <Card variant="panel" className="flex items-center gap-3 px-6 py-5">
          <Loader2
            className="h-5 w-5 animate-spin text-primary"
            aria-hidden="true"
          />
          <span className="font-mono text-xs tracking-wider text-muted-soft uppercase">
            Verifying Admin Clearance...
          </span>
        </Card>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card variant="panel" className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-primary-soft/35 bg-primary/10">
            <ShieldAlert className="h-6 w-6 text-primary" aria-hidden="true" />
          </div>
          <h1 className="font-display text-3xl tracking-wider uppercase">
            Admin Authentication Required
          </h1>
          <p className="text-sm text-muted">
            Sign in with an authorized Era V Studio staff account to access
            operations and support tools.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <ButtonLink href="/login" variant="primary" size="md">
              Sign In
            </ButtonLink>
            <ButtonLink href="/" variant="secondary" size="md">
              Back Home
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  if (errorStatus === 403 || errorStatus === 401) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card variant="panel" className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-secondary/40 bg-secondary/10">
            <AlertOctagon
              className="h-6 w-6 text-secondary-light"
              aria-hidden="true"
            />
          </div>
          <h1 className="font-display text-3xl tracking-wider uppercase">
            403 Access Denied
          </h1>
          <Alert variant="error">
            {error ||
              "Your account does not hold an active admin role claim."}
          </Alert>
          <p className="text-xs text-muted">
            Signed in as <span className="font-mono text-foreground">{user.email}</span>
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <ButtonLink href="/studio" variant="secondary" size="md">
              Return to Studio
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  if (error || !admin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Card variant="panel" className="space-y-4 text-center">
          <h1 className="font-display text-2xl tracking-wider uppercase">
            Admin Verification Error
          </h1>
          <Alert variant="error">
            {error || "Unable to verify admin permissions."}
          </Alert>
          <div className="flex justify-center gap-3 pt-1">
            <ButtonLink href="/studio" variant="secondary" size="md">
              Return to Studio
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  const navItems: NavItem[] = [
    {
      href: "/admin",
      label: "Overview",
      icon: Activity,
      visible: admin.permissions.canViewOverview,
    },
    {
      href: "/admin/support",
      label: "Support Lookup",
      icon: Headset,
      visible: admin.permissions.canManageSupport,
    },
    {
      href: "/admin/jobs",
      label: "Jobs Queue",
      icon: AlertOctagon,
      visible: admin.permissions.canManageSupport,
    },
    {
      href: "/admin/templates",
      label: "Templates",
      icon: Layers,
      visible: admin.permissions.canManageTemplates,
    },
    {
      href: "/admin/team",
      label: "Team & Roles",
      icon: Users,
      visible: admin.permissions.canManageTeam,
    },
    {
      href: "/admin/audit",
      label: "Audit Log",
      icon: FileClock,
      visible: true,
    },
  ].filter((item) => item.visible);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-foreground/10 pb-5">
        <div className="flex items-center gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-3xl leading-none tracking-wider text-foreground uppercase">
                Admin <span className="text-primary">Console</span>
              </h1>
              <Badge variant="primary-outline" size="xs">
                {admin.role.replace("_", " ")}
              </Badge>
              {admin.isBootstrap ? (
                <Badge variant="neutral" size="xs">
                  Bootstrap
                </Badge>
              ) : null}
            </div>
            <p className="mt-1 font-mono text-xs text-muted">
              {admin.email} &bull; RBAC Operations &amp; Support
            </p>
          </div>
        </div>

        <ButtonLink href="/studio" variant="secondary" size="xs">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Studio</span>
        </ButtonLink>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        <aside className="sticky top-[61px] z-30 -mx-4 w-[calc(100%+2rem)] min-w-0 border-b border-foreground/10 bg-background/90 py-2.5 backdrop-blur-md sm:-mx-6 sm:w-[calc(100%+3rem)] lg:top-[5.25rem] lg:z-auto lg:mx-0 lg:max-h-[calc(100dvh-6.25rem)] lg:w-auto lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:border-b-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <nav
            aria-label="Admin navigation"
            className="flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-6 lg:flex-col lg:overflow-visible lg:px-0"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== "/admin" &&
                  Boolean(pathname?.startsWith(`${item.href}/`)));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold tracking-wider uppercase transition ${
                    active
                      ? "border-primary-soft/45 bg-primary/15 text-primary-light"
                      : "border-foreground/10 bg-surface/60 text-muted-soft hover:border-foreground/20 hover:bg-surface hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        <section className="min-w-0 space-y-6">{children}</section>
      </div>
    </div>
  );
}
