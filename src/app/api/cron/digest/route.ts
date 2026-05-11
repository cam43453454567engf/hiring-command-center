import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { notifyDigest } from "@/lib/slack/notify";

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
  const sb = getServiceClient();
  const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();

  const { data: recent } = await sb
    .from("candidates")
    .select("id, role_id, roles(title)")
    .gte("applied_at", since);

  const rows = (recent ?? []) as Array<{
    id: string;
    role_id: string | null;
    roles: { title: string } | { title: string }[] | null;
  }>;

  const byRoleMap = new Map<string, number>();
  for (const r of rows) {
    const title = Array.isArray(r.roles)
      ? r.roles[0]?.title
      : r.roles?.title;
    const key = title ?? "Unassigned";
    byRoleMap.set(key, (byRoleMap.get(key) ?? 0) + 1);
  }
  const byRole = Array.from(byRoleMap.entries()).map(([role, count]) => ({ role, count }));

  const { count: unreviewed } = await sb
    .from("candidates")
    .select("id", { count: "exact", head: true })
    .eq("is_reviewed", false);

  await notifyDigest({
    total: rows.length,
    byRole,
    unreviewed: unreviewed ?? 0,
  });

  return NextResponse.json({ ok: true, total: rows.length, byRole });
}
