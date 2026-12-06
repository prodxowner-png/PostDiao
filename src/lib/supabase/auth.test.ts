import assert from "node:assert/strict";
import test from "node:test";
import { normalizeE164Phone, resolveSafeNextPath, resolveSafeRedirectUrl } from "./auth";

test("normalizes E.164 input without changing country code", () => {
  assert.equal(normalizeE164Phone("+66 81-234-5678"), "+66812345678");
});

test("rejects local numbers without an explicit country code", () => {
  assert.throws(() => normalizeE164Phone("0812345678"), /E.164/);
});

test("rejects phone values outside E.164 bounds", () => {
  assert.throws(() => normalizeE164Phone("+012345678"), /E.164/);
});

test("allows same-origin app paths including query and hash", () => {
  assert.equal(resolveSafeNextPath("/workspace?tab=posts#today"), "/workspace?tab=posts#today");
});

test("blocks protocol-relative and external redirect destinations", () => {
  assert.equal(resolveSafeNextPath("//evil.example/path"), "/");
  assert.equal(resolveSafeNextPath("https://evil.example/path"), "/");
  assert.equal(resolveSafeNextPath("javascript:alert(1)"), "/");
});

test("blocks backslash-based URL confusion", () => {
  assert.equal(resolveSafeNextPath("/\\evil.example"), "/");
});

import { createSupabaseAuthService, type SupabaseAuthClient } from "./auth";

test("email sign-up and sign-in normalize email addresses", async () => {
  const calls: Array<{ method: string; input: unknown }> = [];
  const client = {
    auth: {
      signUp: async (input: unknown) => { calls.push({ method: "signUp", input }); return { data: {}, error: null }; },
      signInWithPassword: async (input: unknown) => { calls.push({ method: "signInWithPassword", input }); return { data: {}, error: null }; },
    },
  } as unknown as SupabaseAuthClient;
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "https://app.example.com" } } });
  try {
    const service = createSupabaseAuthService(client, { redirectTo: "/" });
    await service.signUpWithEmail("  BOY@EXAMPLE.COM ", "safe-password", " Boy ");
    await service.signInWithEmail(" BOY@EXAMPLE.COM ", "safe-password");
    assert.deepEqual(calls.map((call) => call.input), [
      { email: "boy@example.com", password: "safe-password", options: { data: { display_name: "Boy" }, emailRedirectTo: "https://app.example.com/" } },
      { email: "boy@example.com", password: "safe-password" },
    ]);
  } finally {
    if (originalWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});

test("Google OAuth uses a same-origin callback", async () => {
  let received: unknown;
  const client = {
    auth: { signInWithOAuth: async (input: unknown) => { received = input; return { data: {}, error: null }; } },
  } as unknown as SupabaseAuthClient;
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "https://app.example.com" } } });
  try {
    await createSupabaseAuthService(client, { redirectTo: "/auth/callback?from=google" }).signInWithGoogle();
    assert.deepEqual(received, {
      provider: "google",
      options: { redirectTo: "https://app.example.com/auth/callback?from=google" },
    });
  } finally {
    if (originalWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});

test("SMS OTP normalizes phone and rejects malformed codes", async () => {
  const calls: Array<{ method: string; input: unknown }> = [];
  const client = {
    auth: {
      signInWithOtp: async (input: unknown) => { calls.push({ method: "send", input }); return { data: {}, error: null }; },
      verifyOtp: async (input: unknown) => { calls.push({ method: "verify", input }); return { data: {}, error: null }; },
    },
  } as unknown as SupabaseAuthClient;
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "https://app.example.com" } } });
  try {
    const service = createSupabaseAuthService(client, { redirectTo: "/" });
    await service.sendPhoneOtp("+66 81-234-5678");
    assert.throws(() => service.verifyPhoneOtp("+66812345678", "12ab"), /6-digit/);
    await service.verifyPhoneOtp("+66812345678", "123456");
    assert.deepEqual(calls, [
      { method: "send", input: { phone: "+66812345678", options: { channel: "sms", shouldCreateUser: true } } },
      { method: "verify", input: { phone: "+66812345678", token: "123456", type: "sms" } },
    ]);
  } finally {
    if (originalWindow === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
  }
});

test("email redirect URL is constrained to the current origin", () => {
  assert.equal(
    resolveSafeRedirectUrl("https://app.example.com/auth/confirm", "https://app.example.com"),
    "https://app.example.com/auth/confirm"
  );
  assert.equal(
    resolveSafeRedirectUrl("https://attacker.example/steal", "https://app.example.com"),
    "https://app.example.com"
  );
  assert.equal(
    resolveSafeRedirectUrl("/auth/confirm", "https://app.example.com"),
    "https://app.example.com/auth/confirm"
  );
});
