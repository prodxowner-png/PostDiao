import assert from "node:assert/strict";
import test from "node:test";
import { createConfiguredSupabaseClient } from "./client";

const mockClient = { auth: {} } as never;

test("creates a browser client with persistent session and token refresh", () => {
  let received: unknown[] = [];
  const client = createConfiguredSupabaseClient(
    ((...args: unknown[]) => {
      received = args;
      return mockClient;
    }) as never,
    { url: "https://example.supabase.co", publishableKey: "sb_publishable_test" }
  );

  assert.equal(client, mockClient);
  assert.deepEqual(received[2], {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
  });
});

test("fails closed when public Supabase configuration is missing", () => {
  assert.throws(
    () => createConfiguredSupabaseClient((() => mockClient) as never, {}),
    /Missing VITE_SUPABASE_URL/
  );
});

test("rejects non-HTTPS Supabase endpoints outside localhost", () => {
  assert.throws(
    () => createConfiguredSupabaseClient((() => mockClient) as never, {
      url: "http://db.example.com",
      publishableKey: "sb_publishable_test",
    }),
    /must use HTTPS/
  );
});

test("rejects secret or service-role keys in browser configuration", () => {
  assert.throws(
    () => createConfiguredSupabaseClient((() => mockClient) as never, {
      url: "https://example.supabase.co",
      publishableKey: "service_role_do_not_use",
    }),
    /must never be used in the browser/
  );
});
