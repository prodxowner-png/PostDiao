import assert from "node:assert/strict";
import test from "node:test";
import { normalizeE164Phone, resolveSafeNextPath } from "./auth";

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
