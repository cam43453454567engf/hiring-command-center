import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { sendInterviewInvite } from "@/lib/email/sendInterviewInvite";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const result = await sendInterviewInvite(id);

  if (!result.ok) {
    const status = result.error === "candidate not found" ? 404 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }
  if (result.skipped) {
    return NextResponse.json({ ok: true, skipped: true, reason: result.reason }, { status: 409 });
  }

  // Re-fetch the candidate so the caller sees the updated invited_at.
  const sb = getServiceClient();
  const { data: candidate } = await sb
    .from("candidates")
    .select("*")
    .eq("id", id)
    .single();

  return NextResponse.json({ ok: true, candidate, emailId: result.emailId });
}
