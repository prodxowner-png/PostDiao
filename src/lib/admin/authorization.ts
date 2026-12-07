export interface VerifiedFirebaseAdminIdentity {
  email?: string;
  emailVerified?: boolean;
}

export interface AdminAuthorizationResult {
  isAdmin: boolean;
  email: string | null;
  isDemoAdmin: false;
}

type AdminRequestHeaders = {
  authorization?: unknown;
  [header: string]: unknown;
};

type VerifyFirebaseIdToken = (
  idToken: string,
  apiKey: string
) => Promise<VerifiedFirebaseAdminIdentity | null>;

/**
 * Resolve platform-admin access exclusively from a verified Firebase ID token.
 * Deliberately ignores demo headers and all caller-supplied identity fields.
 */
export async function resolveVerifiedAdminFromHeaders(
  headers: AdminRequestHeaders,
  firebaseApiKey: string,
  verifyFirebaseIdToken: VerifyFirebaseIdToken,
  isAdminEmail: (email: string) => boolean
): Promise<AdminAuthorizationResult> {
  const authHeader = String(headers.authorization || '').trim();
  if (!authHeader.startsWith('Bearer ') || !firebaseApiKey) {
    return { isAdmin: false, email: null, isDemoAdmin: false };
  }

  const idToken = authHeader.slice(7).trim();
  if (idToken.length <= 20) {
    return { isAdmin: false, email: null, isDemoAdmin: false };
  }

  try {
    const identity = await verifyFirebaseIdToken(idToken, firebaseApiKey);
    const email = identity?.email?.trim() || '';
    if (!email || identity?.emailVerified !== true) {
      return { isAdmin: false, email: null, isDemoAdmin: false };
    }

    return {
      isAdmin: isAdminEmail(email),
      email,
      isDemoAdmin: false,
    };
  } catch {
    return { isAdmin: false, email: null, isDemoAdmin: false };
  }
}


/** Defense-in-depth route guard: demo identities are never platform admins. */
export function hasVerifiedAdminAccess(admin: {
  isAdmin: boolean;
  isDemoAdmin: boolean;
}): boolean {
  return admin.isAdmin && admin.isDemoAdmin === false;
}
