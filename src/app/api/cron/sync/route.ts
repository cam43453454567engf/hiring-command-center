import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase/server";
import {
  fetchJotFormSubmissions,
  normalizeJotFormSubmission,
} from "@/lib/mappers/jotform";
import {
  fetchTypeFormResponses,
  fetchTypeFormFieldTitles,
  normalizeTypeFormResponse,
} from "@/lib/mappers/typeform";
import { upsertApplication } from "@/lib/ingest/upsert";
import { mapPositionToRole } from "@/lib/ingest/positionRouting";
import { notifyNewApplication } from "@/lib/slack/notify";
import type { Role } from "@/lib/types";

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${process.env.CRON_SECRET ?? ""}`;
  if (process.env.CRON_SECRET && header === expected) return true;
  // Vercel Cron sends its own user-agent. Accept if running on Vercel without CRON_SECRET configured.
  if (!process.env.CRON_SECRET && req.headers.get("user-agent")?.includes("vercel-cron")) {
    return true;
  }
  // Allow unauthenticated calls in dev only (NODE_ENV=development).
  return process.env.NODE_ENV !== "production";
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const minutes = Number(url.searchParams.get("minutes") ?? "30");
  const sinceIso = new Date(Date.now() - minutes * 60_000).toISOString();

  const sb = getServiceClient();
  const { data: roles } = await sb
    .from("roles")
    .select("*")
    .eq("is_active", true);

  const activeRoles = (roles ?? []) as Role[];
  const results: {
    role: string;
    source: string;
    fetched: number;
    inserted: number;
    errors: string[];
  }[] = [];

  const jfKey = process.env.JOTFORM_API_KEY;
  const tfToken = process.env.TYPEFORM_TOKEN;

  for (const role of activeRoles) {
    if (role.jotform_id && jfKey) {
      const errors: string[] = [];
      let inserted = 0;
      let fetched = 0;
      try {
        const subs = await fetchJotFormSubmissions({
          apiKey: jfKey,
          formId: role.jotform_id,
          sinceIso,
        });
        fetched = subs.length;
        for (const s of subs) {
          try {
            const app = normalizeJotFormSubmission(s);
            const r = await upsertApplication(app);
            if (r.inserted && r.role) {
              inserted++;
              await notifyNewApplication({
                name: app.name,
                email: app.email,
                roleTitle: r.role.title,
                source: "jotform",
                loomUrl: app.loom_url,
                candidateId: r.candidateId,
                location: app.location,
              });
            }
          } catch (e) {
            errors.push(e instanceof Error ? e.message : String(e));
          }
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
      results.push({ role: role.title, source: "jotform", fetched, inserted, errors });
    }

    if (role.typeform_id && tfToken) {
      const errors: string[] = [];
      let inserted = 0;
      let fetched = 0;
      try {
        const titles = await fetchTypeFormFieldTitles({ token: tfToken, formId: role.typeform_id });
        const items = await fetchTypeFormResponses({
          token: tfToken,
          formId: role.typeform_id,
          sinceIso,
        });
        fetched = items.length;
        for (const it of items) {
          try {
            const app = normalizeTypeFormResponse(role.typeform_id, it, titles);
            const r = await upsertApplication(app);
            if (r.inserted && r.role) {
              inserted++;
              await notifyNewApplication({
                name: app.name,
                email: app.email,
                roleTitle: r.role.title,
                source: "typeform",
                loomUrl: app.loom_url,
                candidateId: r.candidateId,
                location: app.location,
              });
            }
          } catch (e) {
            errors.push(e instanceof Error ? e.message : String(e));
          }
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
      results.push({ role: role.title, source: "typeform", fetched, inserted, errors });
    }
  }

  // Unified hiring form pass: a single Typeform that all candidates fill out,
  // routed to a role by their answer to "What position are you applying for?"
  // (instead of one form per role). Existing per-role forms above keep working
  // during the migration overlap.
  const unifiedFormId = process.env.TYPEFORM_UNIFIED_ID;
  if (unifiedFormId && tfToken) {
    const errors: string[] = [];
    let inserted = 0;
    let unmatched = 0;
    let fetched = 0;
    const unmatchedSamples: { name: string; position: string | null | undefined }[] = [];
    try {
      const titles = await fetchTypeFormFieldTitles({ token: tfToken, formId: unifiedFormId });
      const items = await fetchTypeFormResponses({
        token: tfToken,
        formId: unifiedFormId,
        sinceIso,
      });
      fetched = items.length;
      for (const it of items) {
        try {
          const app = normalizeTypeFormResponse(unifiedFormId, it, titles);
          const role = mapPositionToRole(app.position_answer ?? null, activeRoles);
          if (!role) {
            unmatched++;
            if (unmatchedSamples.length < 3) {
              unmatchedSamples.push({ name: app.name, position: app.position_answer });
            }
            continue;
          }
          const r = await upsertApplication(app, { overrideRole: role });
          if (r.inserted && r.role) {
            inserted++;
            await notifyNewApplication({
              name: app.name,
              email: app.email,
              roleTitle: r.role.title,
              source: "typeform",
              loomUrl: app.loom_url,
              candidateId: r.candidateId,
              location: app.location,
            });
          }
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
    results.push({
      role: "(unified — routed by position)",
      source: "typeform",
      fetched,
      inserted,
      errors: [
        ...errors,
        ...(unmatched > 0
          ? [
              `${unmatched} unmatched (no role for position): ${unmatchedSamples
                .map((s) => `${s.name}=${s.position ?? "?"}`)
                .join(", ")}`,
            ]
          : []),
      ],
    });
  }

  const totalInserted = results.reduce((a, r) => a + r.inserted, 0);
  return NextResponse.json({
    ok: true,
    since: sinceIso,
    totalInserted,
    results,
  });
}
