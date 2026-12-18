"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, UserPlus, UserX } from "lucide-react";
import type { AdminRole, AdminTeamMember } from "@retro-studio/shared";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useAdmin } from "@/components/admin/AdminContext";
import { AdminDialog } from "@/components/admin/AdminDialog";
import { formatJobDate } from "@/lib/jobs";

const ROLE_OPTIONS: Array<{ value: AdminRole; label: string }> = [
  { value: "support", label: "Support Agent" },
  { value: "content_editor", label: "Content Editor (Phase 2)" },
  { value: "super_admin", label: "Super Admin" },
];

export default function AdminTeamPage() {
  const { admin, adminFetch } = useAdmin();
  const [members, setMembers] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [newRole, setNewRole] = useState<AdminRole>("support");
  const [appointReason, setAppointReason] = useState("");
  const [appointing, setAppointing] = useState(false);

  const [pendingMutation, setPendingMutation] = useState<{
    action: "update" | "revoke";
    member: AdminTeamMember;
    nextRole?: AdminRole;
  } | null>(null);
  const [mutationReason, setMutationReason] = useState("");
  const [mutating, setMutating] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!admin?.permissions.canManageTeam) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<{ members: AdminTeamMember[] }>(
        "/api/admin/team"
      );
      setMembers(res.members);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load admin team."
      );
    } finally {
      setLoading(false);
    }
  }, [admin?.permissions.canManageTeam, adminFetch]);

  const canManageTeam = Boolean(admin?.permissions.canManageTeam);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!canManageTeam) {
        await Promise.resolve();
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await adminFetch<{ members: AdminTeamMember[] }>(
          "/api/admin/team"
        );
        if (cancelled) return;
        setMembers(res.members);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Unable to load admin team."
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [canManageTeam, adminFetch]);

  if (!admin?.permissions.canManageTeam) {
    return (
      <Card variant="panel" className="space-y-3 py-10 text-center">
        <ShieldAlert
          className="mx-auto h-8 w-8 text-secondary-light"
          aria-hidden="true"
        />
        <h2 className="font-display text-2xl tracking-wider uppercase">
          Super Admin Clearance Required
        </h2>
        <p className="text-xs text-muted">
          Only super_admin accounts can appoint, update, or revoke staff roles.
        </p>
      </Card>
    );
  }

  const handleAppoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || appointReason.trim().length < 3) {
      return;
    }
    setAppointing(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch("/api/admin/team", {
        method: "POST",
        body: JSON.stringify({
          action: "appoint",
          email: email.trim(),
          role: newRole,
          reason: appointReason.trim(),
        }),
      });
      setNotice(`Appointed ${email.trim()} as ${newRole}.`);
      setEmail("");
      setAppointReason("");
      await loadTeam();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to appoint admin."
      );
    } finally {
      setAppointing(false);
    }
  };

  const handleConfirmMutation = async () => {
    if (!pendingMutation || mutationReason.trim().length < 3) {
      return;
    }
    setMutating(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch("/api/admin/team", {
        method: "POST",
        body: JSON.stringify({
          action: pendingMutation.action,
          uid: pendingMutation.member.uid,
          ...(pendingMutation.action === "update"
            ? { role: pendingMutation.nextRole }
            : {}),
          reason: mutationReason.trim(),
        }),
      });
      setNotice(
        pendingMutation.action === "revoke"
          ? `Revoked admin access for ${pendingMutation.member.email || pendingMutation.member.uid}.`
          : `Updated ${pendingMutation.member.email || pendingMutation.member.uid} to ${pendingMutation.nextRole}.`
      );
      setPendingMutation(null);
      setMutationReason("");
      await loadTeam();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update admin role."
      );
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl tracking-wider uppercase">
          Admin Team &amp; RBAC Roles
        </h2>
        <p className="text-xs text-muted">
          Appoint existing verified Firebase users to staff roles. Demotions and
          revocations immediately revoke active refresh tokens.
        </p>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card variant="panel" padding="lg">
        <form onSubmit={handleAppoint} className="space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="font-display text-xl tracking-wider uppercase">
              Appoint Staff Member
            </h3>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1">
              <label
                htmlFor="appoint-email"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Account Email
              </label>
              <input
                id="appoint-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@domain.com"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="appoint-role"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Role
              </label>
              <select
                id="appoint-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as AdminRole)}
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground focus:border-primary-soft focus:outline-none"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="appoint-reason"
                className="block font-mono text-[11px] font-bold tracking-wider text-muted-soft uppercase"
              >
                Audit Reason
              </label>
              <input
                id="appoint-reason"
                type="text"
                required
                minLength={3}
                value={appointReason}
                onChange={(e) => setAppointReason(e.target.value)}
                placeholder="e.g., Onboarding customer support specialist"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={appointing || appointReason.trim().length < 3}
            >
              {appointing ? "Appointing..." : "Appoint Admin"}
            </Button>
          </div>
        </form>
      </Card>

      <Card variant="panel" padding="sm">
        <div
          tabIndex={0}
          role="region"
          aria-label="Admin team members table"
          className="admin-table-wrapper"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
                <th scope="col">Appointed By</th>
                <th scope="col">Updated</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    Loading admin team...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted">
                    No admin_users records yet.
                  </td>
                </tr>
              ) : (
                members.map((member) => (
                  <tr key={member.uid}>
                    <td>
                      <div className="text-xs font-semibold text-foreground">
                        {member.email || member.uid}
                      </div>
                      <div className="font-mono text-[10px] text-muted">
                        {member.uid}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={
                            member.role === "super_admin"
                              ? "primary-outline"
                              : "neutral"
                          }
                          size="xs"
                        >
                          {member.role}
                        </Badge>
                        {member.isBootstrap ? (
                          <Badge variant="neutral" size="xs">
                            ENV BOOTSTRAP
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="font-mono text-xs text-muted">
                      {member.appointedBy}
                    </td>
                    <td className="font-mono text-xs text-muted whitespace-nowrap">
                      {member.updatedAt
                        ? formatJobDate(member.updatedAt)
                        : "—"}
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Change role for ${member.email || member.uid}`}
                          value={member.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as AdminRole;
                            if (nextRole !== member.role) {
                              setMutationReason("");
                              setPendingMutation({
                                action: "update",
                                member,
                                nextRole,
                              });
                            }
                          }}
                          className="rounded-lg border border-foreground/15 bg-background px-2 py-1 text-xs text-foreground"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value}
                            </option>
                          ))}
                        </select>
                        {!member.isBootstrap ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              setMutationReason("");
                              setPendingMutation({
                                action: "revoke",
                                member,
                              });
                            }}
                          >
                            <UserX className="h-3 w-3" aria-hidden="true" />
                            <span>Revoke</span>
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <AdminDialog
        open={Boolean(pendingMutation)}
        onClose={() => setPendingMutation(null)}
        title={
          pendingMutation?.action === "revoke"
            ? "Revoke Admin Access"
            : "Confirm Role Change"
        }
        subtitle={
          pendingMutation
            ? `${pendingMutation.member.email || pendingMutation.member.uid}`
            : undefined
        }
      >
        {pendingMutation ? (
          <div className="space-y-4">
            <p className="text-xs text-muted-soft">
              {pendingMutation.action === "revoke"
                ? "This removes all admin Custom Claims and immediately revokes active refresh tokens."
                : `Change role from ${pendingMutation.member.role} to ${pendingMutation.nextRole}.`}
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="team-mutation-reason"
                className="block font-mono text-xs font-bold tracking-wider text-muted-soft uppercase"
              >
                Audit Reason (Required)
              </label>
              <input
                id="team-mutation-reason"
                type="text"
                autoFocus
                value={mutationReason}
                onChange={(e) => setMutationReason(e.target.value)}
                placeholder="e.g., Role transition or offboarding"
                className="w-full rounded-lg border border-foreground/15 bg-background px-3 py-2 text-sm text-foreground placeholder:text-subtle focus:border-primary-soft focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPendingMutation(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={mutating || mutationReason.trim().length < 3}
                onClick={() => void handleConfirmMutation()}
              >
                {mutating ? "Updating..." : "Confirm & Audit"}
              </Button>
            </div>
          </div>
        ) : null}
      </AdminDialog>
    </div>
  );
}
