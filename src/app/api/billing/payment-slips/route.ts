import { BillingError, submitPaymentSlip } from "../../../../lib/supabase/billing";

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
    { error: "internal_error", message: "ไม่สามารถส่งสลิปได้ในขณะนี้" },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  try {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return Response.json(
        { error: "invalid_form_data" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const file = formData.get("file");

    if (typeof file === "string" || !(file instanceof File)) {
      return Response.json(
        { error: "slip_file_required" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const paymentSlip = await submitPaymentSlip({
      workspaceId: String(formData.get("workspaceId") ?? ""),
      planCode: String(formData.get("planCode") ?? ""),
      transferRef: String(formData.get("transferRef") ?? "").trim() || null,
      note: String(formData.get("note") ?? ""),
      file,
    });

    return Response.json(
      { payment_slip: paymentSlip },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
