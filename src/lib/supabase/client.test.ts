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

test("rejects non-HTTPS Supabase endpoints outside loopback", () => {
  assert.throws(
    () => createConfiguredSupabaseClient((() => mockClient) as never, {
      url: "http://db.example.com",
      publishableKey: "sb_publishable_test",
    }),
    /must use HTTPS/
  );
});

test("allows Supabase CLI loopback URLs over HTTP", () => {
  for (const url of [
    "http://127.0.0.1:54321",
    "http://localhost:54321",
    "http://[::1]:54321",
  ]) {
    assert.doesNotThrow(() =>
      createConfiguredSupabaseClient((() => mockClient) as never, {
        url,
        publishableKey: "sb_publishable_test",
      })
    );
  }
});

test("rejects secret or service-role keys in browser configuration", () => {
  for (const publishableKey of [
    "service_role_do_not_use",
    "sb_secret_do_not_use",
  ]) {
    assert.throws(
      () => createConfiguredSupabaseClient((() => mockClient) as never, {
        url: "https://example.supabase.co",
        publishableKey,
      }),
      /must never be used in the browser/
    );
  }
});

test("rejects a legacy JWT whose decoded role is service_role", () => {
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  const legacyServiceRoleKey = `eyJhbGciOiJIUzI1NiJ9.${payload}.signature`;

  assert.throws(
    () => createConfiguredSupabaseClient((() => mockClient) as never, {
      url: "https://example.supabase.co",
      publishableKey: legacyServiceRoleKey,
    }),
    /must never be used in the browser/
  );
});
