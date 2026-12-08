import { createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";

type SupabaseJwk = JsonWebKey & {
  kid?: string;
  alg?: string;
  use?: string;
  key_ops?: string[];
};

type SupabaseJwtHeader = {
  alg?: string;
  kid?: string;
  typ?: string;
};

export type SupabaseJwtClaims = {
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  sub: string;
  role: string;
  email?: string;
  phone?: string;
  app_metadata?: Record<string, unknown>;
  [claim: string]: unknown;
};

type JwksResponse = { keys?: SupabaseJwk[] };

export type SupabaseJwtVerifierOptions = {
  supabaseUrl: string;
  fetcher?: typeof fetch;
  now?: () => number;
  cacheTtlMs?: number;
  clockToleranceSeconds?: number;
  jwksRefreshCooldownMs?: number;
};

export class SupabaseJwtVerificationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "malformed_token"
      | "unsupported_algorithm"
      | "jwks_unavailable"
      | "signing_key_not_found"
      | "invalid_signature"
      | "invalid_claims"
  ) {
    super(message);
    this.name = "SupabaseJwtVerificationError";
  }
}

function decodeSegment<T>(segment: string): T {
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
  } catch {
    throw new SupabaseJwtVerificationError("Malformed JWT segment", "malformed_token");
  }
}

function getAudience(value: string | string[]): string[] {
  return Array.isArray(value) ? value : [value];
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

function verifyWithJwk(
  signingInput: string,
  signature: Buffer,
  header: SupabaseJwtHeader,
  jwk: SupabaseJwk
): boolean {
  if (!header.alg || !["ES256", "RS256", "EdDSA"].includes(header.alg)) {
    throw new SupabaseJwtVerificationError("JWT algorithm is not allowed", "unsupported_algorithm");
  }
  if (jwk.use && jwk.use !== "sig") return false;
  if (jwk.key_ops && !jwk.key_ops.includes("verify")) return false;
  if (jwk.alg && jwk.alg !== header.alg) return false;

  try {
    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    if (header.alg === "ES256") {
      if (jwk.kty !== "EC" || jwk.crv !== "P-256") return false;
      return verifySignature(
        "sha256",
        Buffer.from(signingInput),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        signature
      );
    }
    if (header.alg === "RS256") {
      if (jwk.kty !== "RSA") return false;
      return verifySignature("RSA-SHA256", Buffer.from(signingInput), publicKey, signature);
    }
    if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519") return false;
    return verifySignature(null, Buffer.from(signingInput), publicKey, signature);
  } catch {
    return false;
  }
}

/**
 * Verifies Supabase-issued access tokens using the project's public JWKS.
 * This intentionally does not support legacy HS256 shared-secret signing.
 * Use the Auth /user endpoint for projects still using symmetric signing keys.
 */
export function createSupabaseJwtVerifier(options: SupabaseJwtVerifierOptions) {
  const supabaseUrl = new URL(options.supabaseUrl);
  if (supabaseUrl.protocol !== "https:" && !isLoopbackHostname(supabaseUrl.hostname)) {
    throw new Error("Supabase URL must use HTTPS outside loopback addresses");
  }

  const issuer = new URL("/auth/v1", supabaseUrl).toString().replace(/\/$/, "");
  const jwksUrl = new URL("/auth/v1/.well-known/jwks.json", supabaseUrl).toString();
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => Date.now());
  const cacheTtlMs = Math.min(Math.max(options.cacheTtlMs ?? 8 * 60 * 1000, 1_000), 9 * 60 * 1000);
  const clockToleranceSeconds = options.clockToleranceSeconds ?? 30;
  const jwksRefreshCooldownMs = Math.min(
    Math.max(options.jwksRefreshCooldownMs ?? 30_000, 1_000),
    60_000
  );
  let cachedKeys: SupabaseJwk[] | null = null;
  let cacheExpiresAt = 0;
  let lastForcedRefreshAt = Number.NEGATIVE_INFINITY;
  let forcedRefreshPromise: Promise<SupabaseJwk[]> | null = null;

  async function loadKeys(forceRefresh = false): Promise<SupabaseJwk[]> {
    if (!forceRefresh && cachedKeys && now() < cacheExpiresAt) return cachedKeys;

    let response: Response;
    try {
      response = await fetcher(jwksUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new SupabaseJwtVerificationError("Unable to reach Supabase JWKS", "jwks_unavailable");
    }

    if (!response.ok) {
      throw new SupabaseJwtVerificationError("Supabase JWKS request failed", "jwks_unavailable");
    }

    const payload = await response.json() as JwksResponse;
    if (!Array.isArray(payload.keys) || payload.keys.length === 0) {
      throw new SupabaseJwtVerificationError("Supabase JWKS has no asymmetric keys", "jwks_unavailable");
    }

    cachedKeys = payload.keys;
    cacheExpiresAt = now() + cacheTtlMs;
    return cachedKeys;
  }

  async function refreshKeysForUnknownKid(): Promise<SupabaseJwk[]> {
    if (forcedRefreshPromise) return forcedRefreshPromise;

    if (now() - lastForcedRefreshAt < jwksRefreshCooldownMs) {
      return cachedKeys ?? loadKeys();
    }

    lastForcedRefreshAt = now();
    forcedRefreshPromise = loadKeys(true).finally(() => {
      forcedRefreshPromise = null;
    });
    return forcedRefreshPromise;
  }

  return async function verifySupabaseJwt(token: string): Promise<SupabaseJwtClaims> {
    if (typeof token !== "string" || token.length > 16_384) {
      throw new SupabaseJwtVerificationError("Malformed JWT", "malformed_token");
    }
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some((part) => !part)) {
      throw new SupabaseJwtVerificationError("Malformed JWT", "malformed_token");
    }

    const header = decodeSegment<SupabaseJwtHeader>(parts[0]);
    const claims = decodeSegment<SupabaseJwtClaims>(parts[1]);
    if (!header.kid || !header.alg) {
      throw new SupabaseJwtVerificationError("JWT header is missing key metadata", "malformed_token");
    }

    let keys = await loadKeys();
    let jwk = keys.find((key) => key.kid === header.kid);
    if (!jwk) {
      keys = await refreshKeysForUnknownKid();
      jwk = keys.find((key) => key.kid === header.kid);
    }
    if (!jwk) {
      throw new SupabaseJwtVerificationError("JWT signing key was not found", "signing_key_not_found");
    }

    const signature = Buffer.from(parts[2], "base64url");
    if (!verifyWithJwk(`${parts[0]}.${parts[1]}`, signature, header, jwk)) {
      throw new SupabaseJwtVerificationError("JWT signature is invalid", "invalid_signature");
    }

    const currentTime = Math.floor(now() / 1000);
    const validClaims =
      claims.iss === issuer &&
      getAudience(claims.aud).includes("authenticated") &&
      typeof claims.exp === "number" &&
      claims.exp > currentTime - clockToleranceSeconds &&
      typeof claims.iat === "number" &&
      claims.iat <= currentTime + clockToleranceSeconds &&
      isUuid(claims.sub) &&
      claims.role === "authenticated" &&
      (claims.nbf === undefined ||
        (typeof claims.nbf === "number" && claims.nbf <= currentTime + clockToleranceSeconds));

    if (!validClaims) {
      throw new SupabaseJwtVerificationError("JWT claims are invalid", "invalid_claims");
    }

    return claims;
  };
}
