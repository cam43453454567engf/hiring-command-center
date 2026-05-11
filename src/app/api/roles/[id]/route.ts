import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import type { RoleResource, RoleUrgency } from "@/lib/types";

interface PatchRoleBody {
  title?: string;
  hire_by_date?: string | null;
  target_headcount?: number;
  urgency?: RoleUrgency;
  is_active?: boolean;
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

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as PatchRoleBody;
  const sb = getServiceClient();

  // Build the update set explicitly so we never write fields the caller didn't send.
  const update: Record<string, unknown> = {};
  if (body.title !== undefined) update.title = body.title;
  if (body.hire_by_date !== undefined) update.hire_by_date = body.hire_by_date || null;
  if (body.target_headcount !== undefined) update.target_headcount = Math.max(1, Number(body.target_headcount));
  if (body.urgency !== undefined) update.urgency = body.urgency;
  if (body.is_active !== undefined) update.is_active = body.is_active;
  if (body.apply_url !== undefined) update.apply_url = body.apply_url || null;
  if (body.role_description_url !== undefined) update.role_description_url = body.role_description_url || null;
  if (body.contractor_agreement_url !== undefined) update.contractor_agreement_url = body.contractor_agreement_url || null;
  if (body.onboarding_guide_url !== undefined) update.onboarding_guide_url = body.onboarding_guide_url || null;
  if (body.bootcamp_url !== undefined) update.bootcamp_url = body.bootcamp_url || null;
  if (body.interview_framework_url !== undefined) update.interview_framework_url = body.interview_framework_url || null;
  if (body.compensation !== undefined) update.compensation = body.compensation || null;
  if (body.employment_type !== undefined) update.employment_type = body.employment_type || null;
  if (body.role_location !== undefined) update.role_location = body.role_location || null;
  if (body.additional_resources !== undefined) update.additional_resources = body.additional_resources;
  if (body.test_project_email_subject !== undefined) {
    update.test_project_email_subject = body.test_project_email_subject || null;
  }
  if (body.test_project_email_body !== undefined) {
    update.test_project_email_body = body.test_project_email_body || null;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  const { data, error } = await sb.from("roles").update(update).eq("id", id).select("*").single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, role: data });
}
