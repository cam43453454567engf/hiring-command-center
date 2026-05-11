interface NewApplicationArgs {
  name: string;
  email: string | null;
  roleTitle: string;
  source: "jotform" | "typeform";
  loomUrl: string | null;
  candidateId: string;
  location: string | null;
}

const CHANNEL = process.env.SLACK_CHANNEL_HIRING_APPS ?? "";
const TOKEN = process.env.SLACK_BOT_TOKEN;

async function post(payload: unknown): Promise<{ ts: string; channel: string } | null> {
  if (!TOKEN || !CHANNEL) {
    console.warn("[slack] missing SLACK_BOT_TOKEN or SLACK_CHANNEL_HIRING_APPS");
    return null;
  }
  const res = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    ok: boolean;
    error?: string;
    ts?: string;
    channel?: string;
  };
  if (!data.ok) {
    console.warn("[slack] post failed:", data.error);
    return null;
  }
  return data.ts && data.channel ? { ts: data.ts, channel: data.channel } : null;
}

async function pinMessage(channel: string, ts: string) {
  if (!TOKEN) return;
  const res = await fetch("https://slack.com/api/pins.add", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel, timestamp: ts }),
  });
  const data = (await res.json()) as { ok: boolean; error?: string };
  if (!data.ok) console.warn("[slack] pin failed:", data.error);
}

export async function notifyNewApplication(args: NewApplicationArgs) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const viewUrl = `${appUrl}/inbox?candidate=${args.candidateId}`;

  const contextFields: string[] = [];
  if (args.location) contextFields.push(`:round_pushpin: ${args.location}`);
  if (args.email) contextFields.push(`:email: ${args.email}`);
  contextFields.push(`:inbox_tray: ${args.source.toUpperCase()}`);

  await post({
    channel: CHANNEL,
    text: `New application: ${args.name} — ${args.roleTitle}`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `🆕 ${args.roleTitle}`, emoji: true },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${args.name}* just applied.`,
        },
      },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: contextFields.join("  •  ") }],
      },
      ...(args.loomUrl
        ? [
            {
              type: "section",
              text: { type: "mrkdwn", text: `🎬 <${args.loomUrl}|Watch Loom video>` },
            },
          ]
        : []),
      {
        type: "actions",
        elements: [
          {
            type: "button",
            style: "primary",
            text: { type: "plain_text", text: "View in dashboard" },
            url: viewUrl,
          },
        ],
      },
    ],
  });
}

interface StarredCandidateArgs {
  name: string;
  email: string | null;
  roleTitle: string;
  candidateId: string;
  location: string | null;
  loomUrl: string | null;
  starredByEmail?: string | null;
}

export async function notifyStarredCandidate(args: StarredCandidateArgs) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const viewUrl = `${appUrl}/inbox?candidate=${args.candidateId}`;
  const hrUserId = process.env.SLACK_HR_MANAGER_USER_ID;
  const starredBy = args.starredByEmail ? ` by *${args.starredByEmail}*` : " by Cameron";

  const contextFields: string[] = [];
  if (args.location) contextFields.push(`:round_pushpin: ${args.location}`);
  if (args.email) contextFields.push(`:email: ${args.email}`);

  const mention = hrUserId ? `<@${hrUserId}> ` : "";

  const result = await post({
    channel: CHANNEL,
    text: `⭐ Candidate flagged for review: ${args.name} — ${args.roleTitle}`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `⭐ Strong candidate flagged for review`,
          emoji: true,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `${mention}*${args.name}* was flagged${starredBy} as a strong candidate for *${args.roleTitle}*. Please review when you get a chance.`,
        },
      },
      ...(contextFields.length
        ? [
            {
              type: "context",
              elements: [
                { type: "mrkdwn", text: contextFields.join("  •  ") },
              ],
            },
          ]
        : []),
      ...(args.loomUrl
        ? [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: `🎬 <${args.loomUrl}|Watch Loom video>`,
              },
            },
          ]
        : []),
      {
        type: "actions",
        elements: [
          {
            type: "button",
            style: "primary",
            text: { type: "plain_text", text: "Review candidate" },
            url: viewUrl,
          },
        ],
      },
    ],
  });

  // Pin the message so the team can browse all flagged candidates later
  // via the channel's Pinned items.
  if (result) {
    await pinMessage(result.channel, result.ts);
  }
}

interface InterviewBookedArgs {
  candidateId: string;
  name: string;
  email: string | null;
  roleTitle: string;
  startTime: string | null;
  /** True when we had no application on file and auto-created the candidate
   *  from the Calendly payload. The team needs to assign a role + review. */
  autoCreated?: boolean;
}

export async function notifyInterviewBooked(args: InterviewBookedArgs) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const viewUrl = `${appUrl}/inbox?candidate=${args.candidateId}`;

  const when = args.startTime
    ? new Date(args.startTime).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
        timeZoneName: "short",
      })
    : "time TBD";

  const contextFields: string[] = [`:calendar: ${when}`];
  if (args.email) contextFields.push(`:email: ${args.email}`);
  if (args.autoCreated) contextFields.push(":warning: no application on file — needs role assignment");

  const headerEmoji = args.autoCreated ? "🆕" : "📅";
  const headerText = args.autoCreated
    ? `🆕 Self-booked candidate (no application) — ${args.roleTitle}`
    : `📅 Interview booked — ${args.roleTitle}`;
  const sectionText = args.autoCreated
    ? `*${args.name}* booked an interview directly — they have no application on file. Auto-added to the pipeline; please assign a role.`
    : `*${args.name}* booked an interview slot.`;

  await post({
    channel: CHANNEL,
    text: `${headerEmoji} Interview booked: ${args.name} — ${args.roleTitle}`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: headerText, emoji: true },
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: sectionText },
      },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: contextFields.join("  •  ") }],
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            style: "primary",
            text: { type: "plain_text", text: "Open candidate" },
            url: viewUrl,
          },
        ],
      },
    ],
  });
}

interface InterviewCanceledArgs {
  candidateId: string;
  name: string;
  email: string | null;
  roleTitle: string;
  startTime: string | null;
  reason: string | null;
  canceledBy: string | null;
}

export async function notifyInterviewCanceled(args: InterviewCanceledArgs) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const viewUrl = `${appUrl}/inbox?candidate=${args.candidateId}`;

  const when = args.startTime
    ? new Date(args.startTime).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
        timeZoneName: "short",
      })
    : "time TBD";

  const contextFields: string[] = [`:calendar: was ${when}`];
  if (args.email) contextFields.push(`:email: ${args.email}`);
  if (args.canceledBy) contextFields.push(`:bust_in_silhouette: canceled by ${args.canceledBy}`);

  await post({
    channel: CHANNEL,
    text: `❌ Interview canceled: ${args.name} — ${args.roleTitle}`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `❌ Interview canceled — ${args.roleTitle}`,
          emoji: true,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${args.name}* canceled their interview slot. Moved back to *Interview Requested*.`,
        },
      },
      ...(args.reason
        ? [
            {
              type: "section",
              text: { type: "mrkdwn", text: `> _${args.reason}_` },
            },
          ]
        : []),
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: contextFields.join("  •  ") }],
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Open candidate" },
            url: viewUrl,
          },
        ],
      },
    ],
  });
}

interface CandidateEmailReplyArgs {
  candidateId: string;
  candidateName: string;
  fromEmail: string;
  fromName: string | null;
  roleTitle: string;
  subject: string;
  snippet: string;
}

export async function notifyCandidateEmailReply(args: CandidateEmailReplyArgs) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const viewUrl = `${appUrl}/inbox?candidate=${args.candidateId}`;
  const replySubject = args.subject.toLowerCase().startsWith("re:")
    ? args.subject
    : `Re: ${args.subject}`;
  const mailto = `mailto:${args.fromEmail}?subject=${encodeURIComponent(replySubject)}`;

  // Slack section blocks have a 3000 char limit per text. Keep the snippet
  // bounded so we never trip that and the message stays scannable.
  const snippet = args.snippet.length > 1500 ? args.snippet.slice(0, 1500) + "..." : args.snippet;

  await post({
    channel: CHANNEL,
    text: `Email reply from ${args.candidateName}: ${args.subject}`,
    // Metadata is invisible to humans but readable by the bot. We use it so
    // the slack-event webhook can route a thread reply back to the right
    // candidate and email address without parsing message text.
    metadata: {
      event_type: "candidate_email_reply",
      event_payload: {
        candidate_id: args.candidateId,
        reply_to_email: args.fromEmail,
        subject: args.subject,
      },
    },
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `New email reply from ${args.candidateName}`,
          emoji: true,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*From:* ${args.fromName ? `${args.fromName} <${args.fromEmail}>` : args.fromEmail}\n*Role:* ${args.roleTitle}\n*Subject:* ${args.subject}`,
        },
      },
      {
        type: "section",
        text: { type: "mrkdwn", text: `>>> ${snippet.replace(/\n/g, "\n>>> ")}` },
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: "💬 *Reply in thread* below to send as email back to the candidate.",
          },
        ],
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            style: "primary",
            text: { type: "plain_text", text: "Open candidate" },
            url: viewUrl,
          },
          {
            type: "button",
            text: { type: "plain_text", text: "Reply by email" },
            url: mailto,
          },
        ],
      },
    ],
  });
}

export async function notifyDigest(args: {
  total: number;
  byRole: { role: string; count: number }[];
  unreviewed: number;
}) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const lines = args.byRole
    .map((r) => `• *${r.role}*: ${r.count}`)
    .join("\n");

  await post({
    channel: CHANNEL,
    text: `Daily hiring digest — ${args.total} new in last 24h`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `📬 ${args.total} new applications in the last 24h`,
          emoji: true,
        },
      },
      ...(args.byRole.length
        ? [{ type: "section", text: { type: "mrkdwn", text: lines } }]
        : []),
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `${args.unreviewed} total unreviewed across pipeline`,
          },
        ],
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Open Inbox" },
            url: `${appUrl}/inbox`,
          },
        ],
      },
    ],
  });
}
