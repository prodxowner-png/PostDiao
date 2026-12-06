import { useEffect, type ReactNode } from "react";
import { useSupabaseAuth } from "../../context/SupabaseAuthContext";
import { resolveSafeNextPath } from "../../lib/supabase/auth";

export function ProtectedRoute({
  children,
  redirectTo = "/login",
  fallback = null,
}: {
  children: ReactNode;
  redirectTo?: string;
  fallback?: ReactNode;
}) {
  const { status } = useSupabaseAuth();

  useEffect(() => {
    if (status !== "unauthenticated") return;
    const next = encodeURIComponent(
      window.location.pathname + window.location.search + window.location.hash
    );
    const safeRedirectTo = resolveSafeNextPath(redirectTo, "/login");
    const target = new URL(safeRedirectTo, window.location.origin);
    target.searchParams.set("next", next);
    window.location.replace(target.toString());
  }, [status, redirectTo]);

  if (status === "loading" || status === "error" || status === "unauthenticated") {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}
