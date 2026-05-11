import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  fetchTypeFormResponseById,
  normalizeTypeFormResponse,
} from "@/lib/mappers/typeform";
import { upsertApplication } from "@/lib/ingest/upsert";
import { notifyNewApplication } from "@/lib/slack/notify";

// TypeForm webhook posts JSON. Optional HMAC SHA256 signature in Typeform-Signature.
// Format: sha256=BASE64. Computed over the raw request body with TYPEFORM_WEBHOOK_SECRET.

function verifySignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.TYPEFORM_WEBHOOK_SECRET;
  if (!secret) return true; // if no secret configured, skip
  if (!header) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  try {
    return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  const token = process.env.TYPEFORM_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "TYPEFORM_TOKEN not set" }, { status: 500 });
  }

  try {
    const raw = await req.text();
    const signature = req.headers.get("typeform-signature");
    if (!verifySignature(raw, signature)) {
      return NextResponse.json({ error: "bad signature" }, { status: 401 });
    }

    const body = JSON.parse(raw) as {
      event_type?: string;
      form_response?: {
        form_id: string;
        token?: string;
        response_id?: string;
      };
    };

    const formId = body.form_response?.form_id;
    const responseId = body.form_response?.response_id ?? body.form_response?.token;
    if (!formId || !responseId) {
      return NextResponse.json({ error: "missing form_id/response_id" }, { status: 400 });
    }

    // Re-fetch from API to get full definition + answers reliably.
    const item = await fetchTypeFormResponseById({ token, formId, responseId });
    if (!item) {
      return NextResponse.json({ error: "response not found" }, { status: 404 });
    }

    const app = normalizeTypeFormResponse(formId, item);
    const result = await upsertApplication(app);

    if (!result.role) {
      return NextResponse.json(
        { ok: true, ignored: true, reason: `form ${formId} not registered to a role` },
      );
    }

    if (result.inserted) {
      await notifyNewApplication({
        name: app.name,
        email: app.email,
        roleTitle: result.role.title,
        source: "typeform",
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
    console.error("[typeform webhook]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "unknown" },
      { status: 500 },
    );
  }
}
