// Bench email — for candidates whose application was strong but the role
// isn't open or staffing right now. Tone matches the rejection template:
// warm, direct, no "we regret to inform you" corporate-speak. The promise we
// make is a real one — we WILL come back to bench candidates when a fit role
// opens, so the copy commits to that.

interface TemplateArgs {
  firstName: string;
  roleTitle: string;
}

export function benchSubject(args: TemplateArgs): string {
  return `About your ${args.roleTitle} application`;
}

export function benchText(args: TemplateArgs): string {
  return `Hi ${args.firstName},

Thanks for applying for the ${args.roleTitle} role with us. Honest update: we liked your application, but we are not actively hiring for this seat right now.

Rather than ghost you or send a flat rejection, we are parking your details on our short list. The plan is simple — when a ${args.roleTitle} opening (or something close) comes up in the next 30 days or so, we will reach out directly.

If you would rather not be considered later, just reply to this email and tell us, and we will close the loop on our side.

Thanks again for putting yourself in front of us.

The team`;
}

export function benchHtml(args: TemplateArgs): string {
  const firstName = escapeHtml(args.firstName);
  const roleTitle = escapeHtml(args.roleTitle);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#ffffff;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;padding:24px;">
      <tr><td>
        <p>Hi ${firstName},</p>
        <p>Thanks for applying for the ${roleTitle} role with us. Honest update: we liked your application, but we are not actively hiring for this seat right now.</p>
        <p>Rather than ghost you or send a flat rejection, we are parking your details on our short list. The plan is simple &mdash; when a ${roleTitle} opening (or something close) comes up in the next 30 days or so, we will reach out directly.</p>
        <p>If you would rather not be considered later, just reply to this email and tell us, and we will close the loop on our side.</p>
        <p>Thanks again for putting yourself in front of us.</p>
        <p>The team</p>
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
