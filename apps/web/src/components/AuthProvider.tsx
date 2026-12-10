"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import {
  AdminRoleSchema,
  type AdminRole,
  type UserProfile,
} from "@retro-studio/shared";
import {
  createGoogleProvider,
  getFirebaseAuth,
  getFirebaseDb,
  isFirebaseClientConfigured,
} from "@/lib/firebase/client";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  adminRole: AdminRole | null;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [configured] = useState(() => isFirebaseClientConfigured());
  const [loading, setLoading] = useState(() => isFirebaseClientConfigured());

  useEffect(() => {
    if (!configured) {
      return;
    }

    const auth = getFirebaseAuth();
    const db = getFirebaseDb();
    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      setUser(firebaseUser);

      if (!firebaseUser) {
        setProfile(null);
        setAdminRole(null);
        setLoading(false);
        return;
      }

      void firebaseUser
        .getIdTokenResult()
        .then((tokenResult) => {
          const parsed = AdminRoleSchema.safeParse(
            tokenResult.claims.adminRole
          );
          setAdminRole(parsed.success ? parsed.data : null);
        })
        .catch(() => {
          setAdminRole(null);
        });

      const userRef = doc(db, "users", firebaseUser.uid);
      unsubscribeProfile = onSnapshot(
        userRef,
        async (snapshot) => {
          if (!snapshot.exists()) {
            const nowIso = new Date().toISOString();
            await setDoc(userRef, {
              uid: firebaseUser.uid,
              email: firebaseUser.email ?? "",
              displayName: firebaseUser.displayName ?? null,
              photoURL: firebaseUser.photoURL ?? null,
              credits: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            setProfile({
              uid: firebaseUser.uid,
              email: firebaseUser.email ?? "",
              displayName: firebaseUser.displayName ?? null,
              photoURL: firebaseUser.photoURL ?? null,
              credits: 0,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          } else {
            const data = snapshot.data();
            setProfile({
              uid: firebaseUser.uid,
              email: String(data.email ?? firebaseUser.email ?? ""),
              displayName: data.displayName ?? firebaseUser.displayName ?? null,
              photoURL: data.photoURL ?? firebaseUser.photoURL ?? null,
              credits: typeof data.credits === "number" ? data.credits : 0,
              createdAt: String(data.createdAt ?? ""),
              updatedAt: String(data.updatedAt ?? ""),
            });
          }
          setLoading(false);
        },
        () => {
          setLoading(false);
        }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
    };
  }, [configured]);

  const signInWithGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    await signInWithPopup(auth, createGoogleProvider());
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const auth = getFirebaseAuth();
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      const auth = getFirebaseAuth();
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName?.trim()) {
        await updateProfile(credential.user, {
          displayName: displayName.trim(),
        });
      }
    },
    []
  );

  const signOutUser = useCallback(async () => {
    const auth = getFirebaseAuth();
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!user) return null;
    return user.getIdToken();
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        adminRole,
        loading,
        configured,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signOutUser,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
