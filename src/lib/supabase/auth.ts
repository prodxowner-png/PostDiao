export type AuthUser = {
  id: string;
  email?: string | null;
  phone?: string | null;
};

export type AuthClaims = Record<string, unknown> & {
  sub?: string;
  email?: string;
  phone?: string;
};

export type AuthResult<T = unknown> = {
  data: T;
  error: { message: string; code?: string } | null;
};

export interface SupabaseAuthClient {
  auth: {
    signUp(input: {
      email: string;
      password: string;
      options?: { data?: Record<string, unknown>; emailRedirectTo?: string };
    }): Promise<AuthResult<{ user: AuthUser | null; session: unknown | null }>>;
    signInWithPassword(input: {
      email: string;
      password: string;
    }): Promise<AuthResult<{ user: AuthUser | null; session: unknown | null }>>;
    signInWithOAuth(input: {
      provider: "google";
      options: { redirectTo: string };
    }): Promise<AuthResult<{ provider: string; url: string | null }>>;
    signInWithOtp(input: {
      phone: string;
      options: { channel: "sms"; shouldCreateUser?: boolean };
    }): Promise<AuthResult<unknown>>;
    verifyOtp(input: {
      phone: string;
      token: string;
      type: "sms";
    }): Promise<AuthResult<{ user: AuthUser | null; session: unknown | null }>>;
    signOut(): Promise<AuthResult<unknown>>;
  };
}

export function normalizeE164Phone(phone: string): string {
  const normalized = phone.trim().replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new Error("Phone number must use E.164 format, for example +66812345678");
  }
  return normalized;
}

/** Only allow same-origin absolute paths as post-auth destinations. */
export function resolveSafeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  try {
    const parsed = new URL(value, "https://postdiao.invalid");
    if (parsed.origin !== "https://postdiao.invalid") return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}

export function resolveSafeRedirectUrl(value: string | null | undefined, origin: string): string {
  try {
    const base = new URL(origin);
    const target = new URL(value || "/", base);
    if (target.origin !== base.origin) return base.origin;
    return target.toString();
  } catch {
    return origin;
  }
}

export function createSupabaseAuthService(
  client: SupabaseAuthClient,
  options: { redirectTo: string; emailRedirectTo?: string }
) {
  const redirectTo = resolveSafeNextPath(options.redirectTo);
  const emailRedirectTo = resolveSafeRedirectUrl(
    options.emailRedirectTo ?? window.location.origin,
    window.location.origin
  );

  return {
    signUpWithEmail(email: string, password: string, displayName?: string) {
      return client.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: displayName?.trim() ? { display_name: displayName.trim() } : undefined,
          emailRedirectTo,
        },
      });
    },

    signInWithEmail(email: string, password: string) {
      return client.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
    },

    signInWithGoogle() {
      return client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: new URL(redirectTo, window.location.origin).toString() },
      });
    },

    sendPhoneOtp(phone: string) {
      return client.auth.signInWithOtp({
        phone: normalizeE164Phone(phone),
        options: { channel: "sms", shouldCreateUser: true },
      });
    },

    verifyPhoneOtp(phone: string, token: string) {
      if (!/^\d{6}$/.test(token.trim())) {
        throw new Error("OTP must be a 6-digit code");
      }
      return client.auth.verifyOtp({
        phone: normalizeE164Phone(phone),
        token: token.trim(),
        type: "sms",
      });
    },

    signOut() {
      return client.auth.signOut();
    },
  };
}
