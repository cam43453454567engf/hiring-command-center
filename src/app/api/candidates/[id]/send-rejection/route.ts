import { NextRequest, NextResponse } from "next/server";
import { sendRejection } from "@/lib/email/sendRejection";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const result = await sendRejection(id);
  if (!result.ok) {
    const status = result.error === "candidate not found" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ ok: true, skipped: !!result.skipped, emailId: result.emailId });
}
