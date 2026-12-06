import { BillingError, listAdminPaymentSlips } from "../../../../lib/supabase/billing";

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
    { error: "internal_error", message: "ไม่สามารถโหลดรายการสลิปได้" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  try {
    const status = new URL(request.url).searchParams.get("status") ?? "pending";
    const paymentSlips = await listAdminPaymentSlips(status);
    return Response.json(
      { payment_slips: paymentSlips },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
