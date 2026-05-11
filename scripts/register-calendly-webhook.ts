// Registers the Calendly webhook subscription that notifies our app
// every time someone books a slot. Run ONCE after the app is deployed.
//
// Required env (in .env.local):
//   CALENDLY_PERSONAL_ACCESS_TOKEN  — https://calendly.com/integrations/api_webhooks
//   NEXT_PUBLIC_APP_URL             — e.g. https://hiring-command-center.vercel.app
//   CALENDLY_WEBHOOK_SIGNING_KEY    — any long random string; Calendly will use it to sign payloads
//
// Run with: npm run register-calendly-webhook
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });
loadEnv();

const TOKEN = process.env.CALENDLY_PERSONAL_ACCESS_TOKEN;
const APP_URL = process.env.NEXT_PUBLIC_APP_URL;
const SIGNING_KEY = process.env.CALENDLY_WEBHOOK_SIGNING_KEY;

async function main() {
  if (!TOKEN) throw new Error("CALENDLY_PERSONAL_ACCESS_TOKEN is required");
  if (!APP_URL) throw new Error("NEXT_PUBLIC_APP_URL is required");
  if (!SIGNING_KEY) throw new Error("CALENDLY_WEBHOOK_SIGNING_KEY is required");

  const callbackUrl = `${APP_URL.replace(/\/$/, "")}/api/ingest/calendly`;

  // 1. Look up the current user to get organization + user URIs.
  const meRes = await fetch("https://api.calendly.com/users/me", {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!meRes.ok) {
    throw new Error(`/users/me failed: ${meRes.status} ${await meRes.text()}`);
  }
  const me = (await meRes.json()) as {
    resource: { uri: string; current_organization: string };
  };
  const userUri = me.resource.uri;
  const orgUri = me.resource.current_organization;
  console.log("Calendly user:", userUri);
  console.log("Organization: ", orgUri);

  // 2. List existing subscriptions across BOTH user and organization scopes;
  //    delete anything pointing at our callback so this script is idempotent
  //    and the signing key always matches what's in our env.
  for (const scope of ["user", "organization"] as const) {
    const listUrl = new URL("https://api.calendly.com/webhook_subscriptions");
    listUrl.searchParams.set("organization", orgUri);
    listUrl.searchParams.set("scope", scope);
    if (scope === "user") listUrl.searchParams.set("user", userUri);
    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    if (!listRes.ok) {
      throw new Error(`list (${scope}) failed: ${listRes.status} ${await listRes.text()}`);
    }
    const list = (await listRes.json()) as {
      collection: { uri: string; callback_url: string }[];
    };
    for (const sub of list.collection) {
      if (sub.callback_url === callbackUrl) {
        console.log(`Deleting existing ${scope}-scoped subscription: ${sub.uri}`);
        const del = await fetch(sub.uri, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${TOKEN}` },
        });
        if (!del.ok && del.status !== 204) {
          console.warn(`  delete returned ${del.status} ${await del.text()}`);
        }
      }
    }
  }

  // 3. Create a fresh organization-scoped subscription so bookings on ANY team
  //    member.s Calendly account flow through. The handler
  //    filters down to the Hiring Intro Call event by name.
  const createRes = await fetch("https://api.calendly.com/webhook_subscriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url: callbackUrl,
      events: ["invitee.created", "invitee.canceled"],
      organization: orgUri,
      scope: "organization",
      signing_key: SIGNING_KEY,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`create failed: ${createRes.status} ${await createRes.text()}`);
  }
  const created = (await createRes.json()) as {
    resource: { uri: string; callback_url: string; state: string };
  };
  console.log("\n✅ Webhook registered");
  console.log("   uri:        ", created.resource.uri);
  console.log("   callback:   ", created.resource.callback_url);
  console.log("   state:      ", created.resource.state);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
