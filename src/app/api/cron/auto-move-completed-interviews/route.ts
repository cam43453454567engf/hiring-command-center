import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (process.env.CRON_SECRET && header === expected) return true;
  if (!process.env.CRON_SECRET && req.headers.get("user-agent")?.includes("vercel-cron")) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

// Move candidates from `interview_booked` to `interview_completed` once their
// scheduled interview has passed by the cushion below. The cushion absorbs
// interviews that overrun and prevents the column from flipping mid-call.
const CUSHION_MIN = 30;

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sb = getServiceClient();
  const cutoffIso = new Date(Date.now() - CUSHION_MIN * 60_000).toISOString();

  const { data: ready, error } = await sb
    .from("candidates")
    .select("id, name, interview_at, stage")
    .eq("stage", "interview_booked")
    .not("interview_at", "is", null)
    .lt("interview_at", cutoffIso);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const moved: { id: string; name: string; interview_at: string }[] = [];
  for (const c of ready ?? []) {
    await sb.from("stage_history").insert({
      candidate_id: c.id,
      from_stage: "interview_booked",
      to_stage: "interview_completed",
      changed_by_email: null,
    });
    const { error: updErr } = await sb
      .from("candidates")
      .update({ stage: "interview_completed" })
      .eq("id", c.id);
    if (!updErr) {
      moved.push({ id: c.id as string, name: c.name as string, interview_at: c.interview_at as string });
    }
  }

  return NextResponse.json({
    ok: true,
    cushion_min: CUSHION_MIN,
    cutoff: cutoffIso,
    candidates_ready: ready?.length ?? 0,
    moved: moved.length,
    results: moved,
  });
}
