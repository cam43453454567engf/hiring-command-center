import { Resend } from "resend";

let _client: Resend | null = null;

function client(): Resend {
  if (_client) return _client;
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    throw new Error("RESEND_API_KEY is not set");
  }
  _client = new Resend(key);
  return _client;
}

export interface SendEmailArgs {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  id: string | null;
  error: string | null;
}

export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const from = process.env.EMAIL_FROM;
  const replyTo = process.env.EMAIL_REPLY_TO;
  if (!from) {
    return { id: null, error: "EMAIL_FROM is not set" };
  }

  try {
    const res = await client().emails.send({
      from,
      to: args.to,
      replyTo: replyTo || undefined,
      subject: args.subject,
      text: args.text,
      html: args.html,
    });
    if (res.error) {
      return { id: null, error: res.error.message ?? "Resend returned an error" };
    }
    return { id: res.data?.id ?? null, error: null };
  } catch (err) {
    return { id: null, error: err instanceof Error ? err.message : String(err) };
  }
}

export function firstName(fullName: string | null | undefined): string {
  if (!fullName) return "there";
  const trimmed = fullName.trim();
  if (!trimmed) return "there";
  return trimmed.split(/\s+/)[0];
}
