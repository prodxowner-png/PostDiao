import { BillingError, reviewPaymentSlip } from "../../../../../../lib/supabase/billing";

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
    { error: "internal_error", message: "ไม่สามารถบันทึกผลตรวจสลิปได้" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: "invalid_json" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const payload =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>)
        : {};

    const result = await reviewPaymentSlip({
      slipId: id,
      action: String(payload.action ?? ""),
      reason: typeof payload.reason === "string" ? payload.reason : undefined,
    });

    return Response.json(
      { result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
