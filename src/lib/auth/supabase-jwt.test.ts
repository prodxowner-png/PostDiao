import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import {
  createSupabaseJwtVerifier,
  SupabaseJwtVerificationError,
  type SupabaseJwtClaims,
} from "./supabase-jwt";

const nowSeconds = 1_800_000_000;
const issuer = "https://project.example.supabase.co/auth/v1";
const subject = "123e4567-e89b-42d3-a456-426614174000";
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "ES256", use: "sig", key_ops: ["verify"] };

function makeToken(overrides: Partial<SupabaseJwtClaims> = {}, kid = "test-key") {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid, typ: "JWT" })).toString("base64url");
  const claims: SupabaseJwtClaims = {
    iss: issuer,
    aud: "authenticated",
    exp: nowSeconds + 300,
    iat: nowSeconds,
    sub: subject,
    role: "authenticated",
    ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = sign("sha256", Buffer.from(signingInput), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${signingInput}.${signature}`;
}

function createVerifier() {
  let requests = 0;
  const verifier = createSupabaseJwtVerifier({
    supabaseUrl: "https://project.example.supabase.co",
    now: () => nowSeconds * 1000,
    fetcher: async (url) => {
      requests += 1;
      assert.equal(url, "https://project.example.supabase.co/auth/v1/.well-known/jwks.json");
      return new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  return { verifier, getRequests: () => requests };
}

test("verifies a valid Supabase ES256 access token and caches JWKS", async () => {
  const { verifier, getRequests } = createVerifier();
  const claims = await verifier(makeToken());
  assert.equal(claims.sub, subject);
  await verifier(makeToken());
  assert.equal(getRequests(), 1);
});

test("rejects malformed JWTs", async () => {
  const { verifier } = createVerifier();
  await assert.rejects(
    () => verifier("not-a-jwt"),
    (error: unknown) => error instanceof SupabaseJwtVerificationError && error.code === "malformed_token"
  );
});

test("rejects tampered signatures", async () => {
  const { verifier } = createVerifier();
  const token = makeToken();
  const [header, payload, encodedSignature] = token.split(".");
  const signature = Buffer.from(encodedSignature, "base64url");
  signature[0] ^= 0xff;
  const tampered = `${header}.${payload}.${signature.toString("base64url")}`;
  await assert.rejects(
    () => verifier(tampered),
    (error: unknown) => error instanceof SupabaseJwtVerificationError && error.code === "invalid_signature"
  );
});

test("rejects wrong issuer, audience, expiry, subject, and role", async () => {
  const { verifier } = createVerifier();
  const invalidClaims: Array<Partial<SupabaseJwtClaims>> = [
    { iss: "https://attacker.example/auth/v1" },
    { aud: "anon" },
    { exp: nowSeconds - 60 },
    { sub: "not-a-uuid" },
    { role: "service_role" },
  ];
  for (const claims of invalidClaims) {
    await assert.rejects(
      () => verifier(makeToken(claims)),
      (error: unknown) => error instanceof SupabaseJwtVerificationError && error.code === "invalid_claims"
    );
  }
});

test("refreshes JWKS once when an unknown key id is encountered", async () => {
  const { verifier, getRequests } = createVerifier();
  const token = makeToken();
  await verifier(token);
  const unknownKid = makeToken({}, "rotated-key");
  await assert.rejects(
    () => verifier(unknownKid),
    (error: unknown) => error instanceof SupabaseJwtVerificationError && error.code === "signing_key_not_found"
  );
  assert.equal(getRequests(), 2);
});

test("limits repeated forced JWKS refreshes for unknown key ids", async () => {
  const { verifier, getRequests } = createVerifier();
  await verifier(makeToken());
  for (const kid of ["attacker-key-1", "attacker-key-2", "attacker-key-3"]) {
    await assert.rejects(
      () => verifier(makeToken({}, kid)),
      (error: unknown) => error instanceof SupabaseJwtVerificationError && error.code === "signing_key_not_found"
    );
  }
  assert.equal(getRequests(), 2);
});

test("allows the Supabase CLI loopback URL over HTTP", () => {
  assert.doesNotThrow(() =>
    createSupabaseJwtVerifier({
      supabaseUrl: "http://127.0.0.1:54321",
      fetcher: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
    })
  );
});

test("requires HTTPS for remote Supabase URLs", () => {
  assert.throws(
    () => createSupabaseJwtVerifier({ supabaseUrl: "http://project.example.supabase.co" }),
    /must use HTTPS/
  );
});
