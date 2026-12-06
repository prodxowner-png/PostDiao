import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AuthClaims, AuthUser, SupabaseAuthClient } from "../lib/supabase/auth";
import { createSupabaseAuthService } from "../lib/supabase/auth";

type SupabaseAuthState = {
  status: "loading" | "authenticated" | "unauthenticated" | "error";
  user: AuthUser | null;
  claims: AuthClaims | null;
  error: string | null;
};

type AuthEventSession = { user?: AuthUser } | null;

export interface SupabaseAuthContextValue extends SupabaseAuthState {
  signUpWithEmail: ReturnType<typeof createSupabaseAuthService>["signUpWithEmail"];
  signInWithEmail: ReturnType<typeof createSupabaseAuthService>["signInWithEmail"];
  signInWithGoogle: ReturnType<typeof createSupabaseAuthService>["signInWithGoogle"];
  sendPhoneOtp: ReturnType<typeof createSupabaseAuthService>["sendPhoneOtp"];
  verifyPhoneOtp: ReturnType<typeof createSupabaseAuthService>["verifyPhoneOtp"];
  signOut: ReturnType<typeof createSupabaseAuthService>["signOut"];
  refreshClaims: () => Promise<void>;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextValue | null>(null);

export function SupabaseAuthProvider({
  client,
  children,
  redirectTo = "/",
  emailRedirectTo,
}: {
  client: SupabaseAuthClient & {
    auth: SupabaseAuthClient["auth"] & {
      getClaims(): Promise<{ data: { claims: AuthClaims | null } | null; error: { message: string } | null }>;
      onAuthStateChange(
        callback: (event: string, session: AuthEventSession) => void
      ): { data: { subscription: { unsubscribe(): void } } };
    };
  };
  children: ReactNode;
  redirectTo?: string;
  emailRedirectTo?: string;
}) {
  const [state, setState] = useState<SupabaseAuthState>({
    status: "loading",
    user: null,
    claims: null,
    error: null,
  });

  const refreshClaims = useCallback(async () => {
    const { data, error } = await client.auth.getClaims();
    if (error) {
      setState({ status: "error", user: null, claims: null, error: error.message });
      return;
    }
    const claims = data?.claims ?? null;
    const user = claims?.sub
      ? { id: claims.sub, email: claims.email ?? null, phone: claims.phone ?? null }
      : null;
    setState({
      status: user ? "authenticated" : "unauthenticated",
      user,
      claims,
      error: null,
    });
  }, [client]);

  useEffect(() => {
    let active = true;
    void client.auth.getClaims().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setState({ status: "error", user: null, claims: null, error: error.message });
        return;
      }
      const claims = data?.claims ?? null;
      const user = claims?.sub
        ? { id: claims.sub, email: claims.email ?? null, phone: claims.phone ?? null }
        : null;
      setState({
        status: user ? "authenticated" : "unauthenticated",
        user,
        claims,
        error: null,
      });
    });

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, _session) => {
      // Defer SDK calls until after the auth callback returns to avoid auth-lock deadlocks.
      queueMicrotask(() => {
        if (active) void refreshClaims();
      });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client, refreshClaims]);

  const auth = useMemo(
    () => createSupabaseAuthService(client, { redirectTo, emailRedirectTo }),
    [client, redirectTo, emailRedirectTo]
  );

  const value = useMemo<SupabaseAuthContextValue>(
    () => ({ ...state, ...auth, refreshClaims }),
    [state, auth, refreshClaims]
  );

  return <SupabaseAuthContext.Provider value={value}>{children}</SupabaseAuthContext.Provider>;
}

export function useSupabaseAuth(): SupabaseAuthContextValue {
  const context = useContext(SupabaseAuthContext);
  if (!context) {
    throw new Error("useSupabaseAuth must be used inside SupabaseAuthProvider");
  }
  return context;
}
