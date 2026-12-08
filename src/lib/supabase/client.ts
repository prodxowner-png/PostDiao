import { createClient } from "@supabase/supabase-js";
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

export type SupabasePublicEnv = {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
};

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

function isLegacyServiceRoleJwt(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3 || !parts[1]) return false;

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as { role?: unknown };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function createConfiguredSupabaseClient(
  createClientFactory: SupabaseClientFactory,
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

  if (parsedUrl.protocol !== "https:" && !isLoopbackHostname(parsedUrl.hostname)) {
    throw new Error("Supabase URL must use HTTPS outside loopback addresses");
  }

  if (
    /service_role|secret/i.test(publishableKey) ||
    isLegacyServiceRoleJwt(publishableKey)
  ) {
    throw new Error("A Supabase secret/service-role key must never be used in the browser");
  }

  return createClientFactory(url, publishableKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });
}

function readVitePublicEnv(): SupabasePublicEnv {
  return (import.meta.env as SupabasePublicEnv | undefined) ?? {};
}

export function createSupabaseBrowserClient(
  env: SupabasePublicEnv = readVitePublicEnv()
): SupabaseRuntimeClient {
  return createConfiguredSupabaseClient(
    (url, publishableKey, options) =>
      createClient(url, publishableKey, options) as unknown as SupabaseRuntimeClient,
    {
      url: env.VITE_SUPABASE_URL,
      publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY,
    }
  );
}

const publicEnv = readVitePublicEnv();

/** Null until public Supabase configuration is explicitly supplied to the build. */
export const supabaseBrowserClient =
  publicEnv.VITE_SUPABASE_URL?.trim() && publicEnv.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
    ? createSupabaseBrowserClient(publicEnv)
    : null;
