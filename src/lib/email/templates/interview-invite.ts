// Starter copy. Tweak the subject + body until it sounds like you.
// Tokens you can reference inside the template:
//   {firstName}    — first word of candidate's name (falls back to "there")
//   {roleTitle}    — title of the role they applied for (e.g. "AI Implementation Specialist")
//   {bookingLink}  — the shared Calendly URL (CALENDLY_BOOKING_URL env var)

interface TemplateArgs {
  firstName: string;
  roleTitle: string;
  bookingLink: string;
}

export function interviewInviteSubject(args: TemplateArgs): string {
  return `Quick interview for the ${args.roleTitle} role, ${args.firstName}?`;
}

export function interviewInviteText(args: TemplateArgs): string {
  return `Hey ${args.firstName},

Cameron here from the team. Thanks for applying for the ${args.roleTitle} role. Your application stood out and I'd love to jump on a quick intro call.

Grab whatever time works for you here:
${args.bookingLink}

It's a short, casual call. Just to learn more about you, walk you through what we're building, and figure out if there's a fit. Come as you are.

Talk soon,
Cameron
the team`;
}

export function interviewInviteHtml(args: TemplateArgs): string {
  // Plain, deliverability-friendly HTML. No images, no tracking pixels.
  // Inline styles only — most email clients strip <style> blocks.
  const safeLink = escapeHtml(args.bookingLink);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#ffffff;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;padding:24px;">
      <tr><td>
        <p style="margin:0 0 14px 0;">Hey ${escapeHtml(args.firstName)},</p>

        <p style="margin:0 0 14px 0;">Cameron here from License &amp; Scale. Thanks for applying for the <strong>${escapeHtml(args.roleTitle)}</strong> role. Your application stood out and I'd love to jump on a quick intro call.</p>

        <p style="margin:0 0 14px 0;">Grab whatever time works for you here:</p>

        <p style="margin:0 0 18px 0;">
          <a href="${safeLink}" style="display:inline-block;background:#111827;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Book interview</a>
        </p>

        <p style="margin:0 0 14px 0;color:#374151;">Or paste this link in your browser:<br/>
          <a href="${safeLink}" style="color:#2563eb;word-break:break-all;">${safeLink}</a>
        </p>

        <p style="margin:0 0 14px 0;">It's a short, casual call. Just to learn more about you, walk you through what we're building, and figure out if there's a fit. Come as you are.</p>

        <p style="margin:0 0 4px 0;">Talk soon,</p>
        <p style="margin:0;"><strong>Cameron</strong><br/>License &amp; Scale</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
