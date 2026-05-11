// Backlog script — pulls all submissions from registered forms since BACKLOG_SINCE
// and upserts them into candidates. Does NOT send Slack notifications.
// Run with: npm run backlog
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv();
import { getServiceClient } from "../src/lib/supabase/server.js";
import {
  fetchJotFormSubmissions,
  normalizeJotFormSubmission,
} from "../src/lib/mappers/jotform.js";
import {
  fetchTypeFormFieldTitles,
  fetchTypeFormResponses,
  normalizeTypeFormResponse,
} from "../src/lib/mappers/typeform.js";
import { upsertApplication } from "../src/lib/ingest/upsert.js";
import { mapPositionToRole } from "../src/lib/ingest/positionRouting.js";
import type { Role } from "../src/lib/types.js";

async function main() {
  const sinceIso = process.env.BACKLOG_SINCE ?? "2026-04-01T00:00:00Z";
  console.log(`Backfilling since ${sinceIso}`);

  const sb = getServiceClient();
  const { data: roles, error } = await sb.from("roles").select("*").eq("is_active", true);
  if (error) throw error;

  const jfKey = process.env.JOTFORM_API_KEY;
  const tfToken = process.env.TYPEFORM_TOKEN;

  let totalInserted = 0;

  for (const role of (roles ?? []) as Role[]) {
    console.log(`\n=== ${role.title} ===`);
    if (role.jotform_id && jfKey) {
      const subs = await fetchJotFormSubmissions({
        apiKey: jfKey,
        formId: role.jotform_id,
        sinceIso,
      });
      console.log(`  JotForm ${role.jotform_id}: ${subs.length} submissions`);
      for (const s of subs) {
        try {
          const app = normalizeJotFormSubmission(s);
          const r = await upsertApplication(app);
          if (r.inserted) {
            totalInserted++;
            console.log(`    + inserted ${app.name} (${app.email ?? "no email"})`);
          }
        } catch (e) {
          console.error("    ! error:", e instanceof Error ? e.message : e);
        }
      }
    }
    if (role.typeform_id && tfToken) {
      const items = await fetchTypeFormResponses({
        token: tfToken,
        formId: role.typeform_id,
        sinceIso,
      });
      console.log(`  TypeForm ${role.typeform_id}: ${items.length} responses`);
      for (const it of items) {
        try {
          const app = normalizeTypeFormResponse(role.typeform_id, it);
          const r = await upsertApplication(app);
          if (r.inserted) {
            totalInserted++;
            console.log(`    + inserted ${app.name} (${app.email ?? "no email"})`);
          }
        } catch (e) {
          console.error("    ! error:", e instanceof Error ? e.message : e);
        }
      }
    }
  }

  // Unified hiring form pass — single Typeform that branches by role via the
  // "What position are you applying for?" answer. Mirrors the cron sync but
  // without Slack notifications, matching this script's quiet-backfill role.
  const unifiedFormId = process.env.TYPEFORM_UNIFIED_ID;
  if (unifiedFormId && tfToken) {
    console.log(`\n=== Unified Typeform (${unifiedFormId}) ===`);
    const titles = await fetchTypeFormFieldTitles({ token: tfToken, formId: unifiedFormId });
    const items = await fetchTypeFormResponses({
      token: tfToken,
      formId: unifiedFormId,
      sinceIso,
    });
    console.log(`  fetched: ${items.length} responses`);
    let unifiedInserted = 0;
    let unmatched = 0;
    for (const it of items) {
      try {
        const app = normalizeTypeFormResponse(unifiedFormId, it, titles);
        const role = mapPositionToRole(app.position_answer ?? null, (roles ?? []) as Role[]);
        if (!role) {
          unmatched++;
          console.log(`    ? no role match: ${app.name} position="${app.position_answer ?? ""}"`);
          continue;
        }
        const r = await upsertApplication(app, { overrideRole: role });
        if (r.inserted) {
          unifiedInserted++;
          totalInserted++;
          console.log(`    + inserted ${app.name} -> ${role.title}`);
        }
      } catch (e) {
        console.error("    ! error:", e instanceof Error ? e.message : e);
      }
    }
    console.log(`  unified done: inserted=${unifiedInserted} unmatched=${unmatched}`);
  } else if (!unifiedFormId) {
    console.log("\n(skipping unified form — TYPEFORM_UNIFIED_ID unset)");
  }

  console.log(`\nDone. Inserted ${totalInserted} new candidates.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
