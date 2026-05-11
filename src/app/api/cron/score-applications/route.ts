import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { scoreApplication, computeOverallScore } from "@/lib/grading/applicationScore";
import type { Candidate, Role } from "@/lib/types";

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (process.env.CRON_SECRET && header === expected) return true;
  if (!process.env.CRON_SECRET && req.headers.get("user-agent")?.includes("vercel-cron")) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? "50");
  const force = url.searchParams.get("force") === "1";

  const sb = getServiceClient();

  // Find candidates with no application_score yet (or all of them if force=1).
  let query = sb.from("candidates").select("*").order("applied_at", { ascending: false }).limit(limit);
  if (!force) query = query.is("application_score", null);
  const { data: candidates, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Cache role lookups so we don't hit the DB N times for N candidates of the same role.
  const roleCache = new Map<string, Role | null>();
  async function getRole(id: string | null): Promise<Role | null> {
    if (!id) return null;
    if (roleCache.has(id)) return roleCache.get(id)!;
    const { data } = await sb.from("roles").select("*").eq("id", id).maybeSingle<Role>();
    const role = data ?? null;
    roleCache.set(id, role);
    return role;
  }

  const results: { id: string; name: string; status: string; score?: number; reason?: string }[] = [];
  for (const c of (candidates ?? []) as Candidate[]) {
    try {
      const role = await getRole(c.role_id);
      const result = await scoreApplication(c, role);
      const overall = computeOverallScore(result.score, c.interview_score ?? null);
      const { error: updateErr } = await sb
        .from("candidates")
        .update({
          application_score: result.score,
          application_score_summary: result.summary,
          application_scored_at: new Date().toISOString(),
          overall_score: overall,
        })
        .eq("id", c.id);
      if (updateErr) throw updateErr;
      results.push({ id: c.id, name: c.name, status: "scored", score: result.score });
    } catch (err) {
      results.push({
        id: c.id,
        name: c.name,
        status: "error",
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json({
    ok: true,
    scanned: candidates?.length ?? 0,
    scored: results.filter((r) => r.status === "scored").length,
    errors: results.filter((r) => r.status === "error").length,
    results,
  });
}
