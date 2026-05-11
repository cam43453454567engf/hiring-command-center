import { NextRequest, NextResponse } from "next/server";
import {
  fetchJotFormSubmissionById,
  normalizeJotFormSubmission,
} from "@/lib/mappers/jotform";
import { upsertApplication } from "@/lib/ingest/upsert";
import { notifyNewApplication } from "@/lib/slack/notify";

// JotForm posts multipart/form-data on submission.
// The `rawRequest` field contains the JSON payload. We extract submissionID
// and then fetch the full submission from the JotForm API for consistency.
export async function POST(req: NextRequest) {
  const apiKey = process.env.JOTFORM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "JOTFORM_API_KEY not set" }, { status: 500 });
  }

  try {
    const contentType = req.headers.get("content-type") ?? "";
    let submissionID: string | null = null;
    let formID: string | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      submissionID = (form.get("submissionID") as string | null) ?? null;
      formID = (form.get("formID") as string | null) ?? null;
    } else if (contentType.includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      submissionID = (body.submissionID as string) ?? null;
      formID = (body.formID as string) ?? null;
    }

    if (!submissionID) {
      return NextResponse.json({ error: "missing submissionID" }, { status: 400 });
    }

    const sub = await fetchJotFormSubmissionById({ apiKey, submissionId: submissionID });
    if (!sub) {
      return NextResponse.json({ error: "submission not found" }, { status: 404 });
    }

    const app = normalizeJotFormSubmission(sub);
    const result = await upsertApplication(app);

    if (!result.role) {
      return NextResponse.json(
        { ok: true, ignored: true, reason: `form ${app.source_form_id} not registered to a role` },
      );
    }

    if (result.inserted) {
      await notifyNewApplication({
        name: app.name,
        email: app.email,
        roleTitle: result.role.title,
        source: "jotform",
        loomUrl: app.loom_url,
        candidateId: result.candidateId,
        location: app.location,
      });
    }

    return NextResponse.json({
      ok: true,
      candidateId: result.candidateId,
      role: result.role.title,
      inserted: result.inserted,
    });
  } catch (err) {
    console.error("[jotform webhook]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "unknown" },
      { status: 500 },
    );
  }
}
