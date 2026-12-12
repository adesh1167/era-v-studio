"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { AdminMeResponse } from "@retro-studio/shared";
import { useAuth } from "@/components/AuthProvider";

interface AdminContextValue {
  admin: AdminMeResponse | null;
  loading: boolean;
  error: string | null;
  errorStatus: number | null;
  refreshAdmin: () => Promise<void>;
  adminFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export class AdminApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading, getIdToken } = useAuth();
  const [admin, setAdmin] = useState<AdminMeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);

  const adminFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const token = await getIdToken();
      if (!token) {
        throw new AdminApiError("Authentication required.", 401);
      }

      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      if (
        init?.body &&
        !(init.body instanceof FormData) &&
        !headers.has("Content-Type")
      ) {
        headers.set("Content-Type", "application/json");
      }

      const response = await fetch(path, {
        ...init,
        headers,
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        throw new AdminApiError(
          data.error || `Request failed (${response.status}).`,
          response.status
        );
      }

      return data as T;
    },
    [getIdToken]
  );

  const refreshAdmin = useCallback(async () => {
    if (authLoading) {
      return;
    }

    if (!user) {
      setAdmin(null);
      setError("Sign in with an authorized admin account to continue.");
      setErrorStatus(401);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setErrorStatus(null);

    try {
      const me = await adminFetch<AdminMeResponse>("/api/admin/me");
      setAdmin(me);
    } catch (err) {
      setAdmin(null);
      if (err instanceof AdminApiError) {
        setError(err.message);
        setErrorStatus(err.status);
      } else {
        setError("Unable to verify admin permissions.");
        setErrorStatus(500);
      }
    } finally {
      setLoading(false);
    }
  }, [adminFetch, authLoading, user]);

  useEffect(() => {
    if (authLoading) {
      return;
    }

    let cancelled = false;
    async function verifyOnMount() {
      if (!user) {
        await Promise.resolve();
        if (cancelled) return;
        setAdmin(null);
        setError("Sign in with an authorized admin account to continue.");
        setErrorStatus(401);
        setLoading(false);
        return;
      }

      try {
        const me = await adminFetch<AdminMeResponse>("/api/admin/me");
        if (cancelled) return;
        setAdmin(me);
        setError(null);
        setErrorStatus(null);
      } catch (err) {
        if (cancelled) return;
        setAdmin(null);
        if (err instanceof AdminApiError) {
          setError(err.message);
          setErrorStatus(err.status);
        } else {
          setError("Unable to verify admin permissions.");
          setErrorStatus(500);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void verifyOnMount();
    return () => {
      cancelled = true;
    };
  }, [adminFetch, authLoading, user]);

  return (
    <AdminContext.Provider
      value={{
        admin,
        loading: authLoading || loading,
        error,
        errorStatus,
        refreshAdmin,
        adminFetch,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error("useAdmin must be used inside <AdminProvider>");
  }
  return ctx;
}
