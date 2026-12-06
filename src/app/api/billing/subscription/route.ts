import { BillingError, getWorkspaceBilling } from "../../../../lib/supabase/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  if (error instanceof BillingError) {
    return Response.json(
      { error: error.code, message: error.message },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    { error: "internal_error", message: "ไม่สามารถโหลดข้อมูล Billing ได้" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  try {
    const workspaceId = new URL(request.url).searchParams.get("workspaceId");
    if (!workspaceId) {
      return Response.json(
        { error: "workspace_id_required" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const data = await getWorkspaceBilling(workspaceId);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
