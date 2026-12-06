import { createBrowserClient } from "@supabase/ssr";

import { requireSupabasePublicEnv } from "../env";

export function createSupabaseBrowserClient() {
  const { supabaseUrl, supabasePublishableKey } = requireSupabasePublicEnv();
  return createBrowserClient(supabaseUrl, supabasePublishableKey);
}
