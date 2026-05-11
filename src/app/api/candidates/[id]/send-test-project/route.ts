import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import { sendEmail, firstName } from "@/lib/email/send";
import type { Candidate, Role } from "@/lib/types";

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const sb = getServiceClient();

  const { data: c, error: cErr } = await sb.from("candidates").select("*").eq("id", id).maybeSingle<Candidate>();
  if (cErr || !c) return NextResponse.json({ error: "candidate not found" }, { status: 404 });
  if (!c.email) return NextResponse.json({ error: "candidate has no email" }, { status: 400 });

  let role: Role | null = null;
  if (c.role_id) {
    const { data } = await sb.from("roles").select("*").eq("id", c.role_id).maybeSingle<Role>();
    role = data ?? null;
  }
  if (!role?.test_project_email_subject || !role?.test_project_email_body) {
    return NextResponse.json(
      { error: "this role has no test project email template — set one on /roles" },
      { status: 400 },
    );
  }

  const vars = {
    name: c.name,
    first_name: firstName(c.name),
    role: role.title,
    email: c.email,
  };
  const subject = renderTemplate(role.test_project_email_subject, vars);
  const text = renderTemplate(role.test_project_email_body, vars);

  const result = await sendEmail({ to: c.email, subject, text });
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  // Move to test_project + add a note logging the send.
  await sb.from("stage_history").insert({
    candidate_id: c.id,
    from_stage: c.stage,
    to_stage: "test_project",
    changed_by_email: null,
  });
  await sb
    .from("candidates")
    .update({ stage: "test_project", is_reviewed: true })
    .eq("id", c.id);
  // Log the full email body in the note so the team can see exactly what was
  // sent without digging into Resend or the candidate's inbox.
  const noteBody = [
    `📤 **Test project email sent** to ${c.email}`,
    ``,
    `**Subject:** ${subject}`,
    ``,
    `---`,
    text,
    `---`,
  ].join("\n");
  await sb.from("notes").insert({
    candidate_id: c.id,
    body: noteBody,
    author_email: "system@hiring",
    is_pinned: false,
  });

  return NextResponse.json({ ok: true, emailId: result.id });
}
