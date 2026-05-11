import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const sb = getServiceClient();
  const { data, error } = await sb
    .from("checklist_items")
    .select("*")
    .eq("candidate_id", id)
    .order("stage")
    .order("sort_order");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

export async function PATCH(
  req: NextRequest,
  _ctx: { params: Promise<{ id: string }> },
) {
  const { id, is_done } = (await req.json()) as { id: string; is_done: boolean };
  const sb = getServiceClient();
  const { error } = await sb
    .from("checklist_items")
    .update({
      is_done,
      done_at: is_done ? new Date().toISOString() : null,
      done_by_email: null,
    })
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
