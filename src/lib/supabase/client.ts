import type { AuthClaims, SupabaseAuthClient } from "./auth";

export interface SupabaseRuntimeClient extends SupabaseAuthClient {
  auth: SupabaseAuthClient["auth"] & {
    getClaims(): Promise<{
      data: { claims: AuthClaims | null } | null;
      error: { message: string } | null;
    }>;
    onAuthStateChange(
      callback: (event: string, session: { user?: { id: string } } | null) => void
    ): { data: { subscription: { unsubscribe(): void } } };
  };
}

export type SupabaseClientFactory = (
  url: string,
  publishableKey: string,
  options: {
    auth: {
      autoRefreshToken: true;
      persistSession: true;
      detectSessionInUrl: true;
    };
  }
) => SupabaseRuntimeClient;

export function createConfiguredSupabaseClient(
  createClient: SupabaseClientFactory,
  env: { url?: string; publishableKey?: string }
): SupabaseRuntimeClient {
  const url = env.url?.trim();
  const publishableKey = env.publishableKey?.trim();

  if (!url || !publishableKey) {
    throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("VITE_SUPABASE_URL must be a valid absolute URL");
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") {
    throw new Error("Supabase URL must use HTTPS outside localhost");
  }

  if (/service_role|secret/i.test(publishableKey)) {
    throw new Error("A Supabase secret/service-role key must never be used in the browser");
  }

  return createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });
}
