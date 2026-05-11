import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import type { RoleResource, RoleUrgency } from "@/lib/types";

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

interface CreateRoleBody {
  title?: string;
  hire_by_date?: string | null;
  target_headcount?: number;
  urgency?: RoleUrgency;
  apply_url?: string | null;
  role_description_url?: string | null;
  contractor_agreement_url?: string | null;
  onboarding_guide_url?: string | null;
  bootcamp_url?: string | null;
  interview_framework_url?: string | null;
  compensation?: string | null;
  employment_type?: string | null;
  role_location?: string | null;
  additional_resources?: RoleResource[];
  test_project_email_subject?: string | null;
  test_project_email_body?: string | null;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as CreateRoleBody;
  const title = (body.title ?? "").trim();
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }
  const sb = getServiceClient();

  // Next priority = max + 1 so new roles fall to the bottom of the list.
  const { data: existing } = await sb
    .from("roles")
    .select("priority")
    .order("priority", { ascending: false })
    .limit(1);
  const nextPriority = ((existing?.[0]?.priority as number | undefined) ?? 0) + 1;

  const slug = slugify(title) || `role-${Date.now()}`;

  const insert = {
    title,
    slug,
    priority: nextPriority,
    hire_by_date: body.hire_by_date ?? null,
    target_headcount: Math.max(1, Number(body.target_headcount ?? 1)),
    urgency: (body.urgency ?? "normal") as RoleUrgency,
    is_active: true,
    apply_url: body.apply_url || null,
    role_description_url: body.role_description_url || null,
    contractor_agreement_url: body.contractor_agreement_url || null,
    onboarding_guide_url: body.onboarding_guide_url || null,
    bootcamp_url: body.bootcamp_url || null,
    interview_framework_url: body.interview_framework_url || null,
    compensation: body.compensation || null,
    employment_type: body.employment_type || "Full Time",
    role_location: body.role_location || "Remote",
    additional_resources: body.additional_resources ?? [],
    test_project_email_subject: body.test_project_email_subject || null,
    test_project_email_body: body.test_project_email_body || null,
  };

  const { data, error } = await sb.from("roles").insert(insert).select("*").single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, role: data });
}
