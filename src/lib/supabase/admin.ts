import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getPublicEnv } from "../env";
import { requireSupabaseServiceRoleKey } from "../env.server";

export function createSupabaseAdminClient() {
  const { NEXT_PUBLIC_SUPABASE_URL } = getPublicEnv();

  if (!NEXT_PUBLIC_SUPABASE_URL) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is required for server-side admin access.");
  }

  return createClient(NEXT_PUBLIC_SUPABASE_URL, requireSupabaseServiceRoleKey(), {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}
