export type WorkspaceAuthorizationResult =
  | {
      ok: true;
      uid: string;
      demo: boolean;
      email?: string;
      workspaceName?: string;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code: string;
      message: string;
    };

export interface ResolveWorkspaceAuthorizationOptions {
  authorizationHeader?: unknown;
  demoHeader?: unknown;
  workspaceId?: string;
  firebaseApiKey: string;
  projectId: string;
  databaseId?: string;
  allowDemo?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Verify a Firebase ID token and prove ownership using a Firestore read made
 * with that same user token. The Firestore rules remain the authorization
 * boundary; a caller-supplied workspaceId alone never grants access.
 */
export async function resolveVerifiedWorkspaceOwner(
  options: ResolveWorkspaceAuthorizationOptions
): Promise<WorkspaceAuthorizationResult> {
  const authHeader = String(options.authorizationHeader || '').trim();
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!idToken) {
    const demoWorkspaceId = String(options.workspaceId || '').trim();
    if (
      options.allowDemo !== false &&
      options.demoHeader === '1' &&
      (demoWorkspaceId === 'ws_demo_postdiao' || demoWorkspaceId === 'ws_demo_matchacraft')
    ) {
      return { ok: true, uid: 'demo', demo: true };
    }
    return {
      ok: false,
      status: 401,
      code: 'auth_required',
      message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
    };
  }

  if (!options.firebaseApiKey || !options.workspaceId) {
    return {
      ok: false,
      status: 403,
      code: 'workspace_required',
      message: 'ไม่พบ Workspace ที่ต้องการใช้งาน',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const databaseId = options.databaseId || '(default)';

  try {
    const lookup = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(options.firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookup.ok) {
      return {
        ok: false,
        status: 401,
        code: 'invalid_auth_token',
        message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
      };
    }

    const identity = (await lookup.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = identity.users?.[0];
    if (!user?.localId) {
      return {
        ok: false,
        status: 401,
        code: 'invalid_auth_token',
        message: 'ไม่สามารถยืนยันตัวตนได้ กรุณาเข้าสู่ระบบใหม่',
      };
    }

    const documentPath =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(options.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/workspaces/${encodeURIComponent(options.workspaceId)}`;
    const workspaceResponse = await fetchImpl(documentPath, {
      headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
    });

    if (workspaceResponse.status === 404 || workspaceResponse.status === 403) {
      return {
        ok: false,
        status: 403,
        code: 'workspace_access_denied',
        message: 'คุณไม่มีสิทธิ์ใช้งาน Workspace นี้',
      };
    }
    if (!workspaceResponse.ok) {
      return {
        ok: false,
        status: 503,
        code: 'workspace_verification_unavailable',
        message: 'ไม่สามารถตรวจสอบสิทธิ์ Workspace ได้ กรุณาลองใหม่',
      };
    }

    const document = (await workspaceResponse.json()) as {
      fields?: {
        ownerId?: { stringValue?: string };
        name?: { stringValue?: string };
      };
    };
    if (document.fields?.ownerId?.stringValue !== user.localId) {
      return {
        ok: false,
        status: 403,
        code: 'workspace_access_denied',
        message: 'คุณไม่มีสิทธิ์ใช้งาน Workspace นี้',
      };
    }

    return {
      ok: true,
      uid: user.localId,
      demo: false,
      email: user.email,
      workspaceName: document.fields.name?.stringValue,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'auth_verification_unavailable',
      message: 'ระบบตรวจสอบตัวตนขัดข้อง กรุณาลองใหม่',
    };
  }
}
