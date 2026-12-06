import { BillingError, getBillingPlans } from "../../../../lib/supabase/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const plans = await getBillingPlans();
    return Response.json(
      { plans },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BillingError) {
      return Response.json(
        { error: error.code, message: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }

    return Response.json(
      { error: "internal_error", message: "ไม่สามารถโหลดแพ็กเกจได้" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
