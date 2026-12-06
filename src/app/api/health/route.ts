export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    status: "ok",
    application: "postdiao-next-foundation",
    timestamp: new Date().toISOString(),
  });
}
