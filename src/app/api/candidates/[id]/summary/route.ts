import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { generateAndStoreSummary } from "@/lib/ingest/upsert";
import type { Role } from "@/lib/types";

// POST /api/candidates/:id/summary
// Regenerates the 3-5 bullet briefing summary for the candidate using their
// current application + qualification fields. Pinned at the top of the Notes
// tab in the drawer.
export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const sb = getServiceClient();

  const { data: candidate } = await sb
    .from("candidates")
    .select("role_id")
    .eq("id", id)
    .maybeSingle<{ role_id: string | null }>();
  if (!candidate) {
    return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  }

  let role: Role | null = null;
  if (candidate.role_id) {
    const { data: roleRow } = await sb
      .from("roles")
      .select("*")
      .eq("id", candidate.role_id)
      .maybeSingle<Role>();
    role = roleRow ?? null;
  }

  try {
    const summary = await generateAndStoreSummary(id, role);
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
