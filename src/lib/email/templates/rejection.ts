// Respectful rejection email. Voice notes:
//   - our team (not corporate "we regret to inform you")
//   - Direct, warm, leaves the door open
//   - No em-dashes / en-dashes
//   - Acknowledges their effort, doesn't pretend the bar wasn't ours

interface TemplateArgs {
  firstName: string;
  roleTitle: string;
}

export function rejectionSubject(args: TemplateArgs): string {
  return `Update on your ${args.roleTitle} application`;
}

export function rejectionText(args: TemplateArgs): string {
  return `Hi ${args.firstName},

Thanks again for applying for the ${args.roleTitle} role with us. We genuinely appreciate the time you put in.

After looking through everything carefully, we have decided to move forward with other candidates whose experience lines up more closely with what we need right now. This is not a reflection of your effort or potential. It is a tight fit call on our side.

We will keep your details on file. If something opens up that looks like a stronger match, we will reach back out. If you have any feedback for us or want to be considered for future roles, just reply to this email and we will read it.

Wishing you the best on what you build next.

The team`;
}

export function rejectionHtml(args: TemplateArgs): string {
  const firstName = escapeHtml(args.firstName);
  const roleTitle = escapeHtml(args.roleTitle);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#ffffff;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;padding:24px;">
      <tr><td>
        <p>Hi ${firstName},</p>
        <p>Thanks again for applying for the ${roleTitle} role with us. We genuinely appreciate the time you put in.</p>
        <p>After looking through everything carefully, we have decided to move forward with other candidates whose experience lines up more closely with what we need right now. This is not a reflection of your effort or potential. It is a tight fit call on our side.</p>
        <p>We will keep your details on file. If something opens up that looks like a stronger match, we will reach back out. If you have any feedback for us or want to be considered for future roles, just reply to this email and we will read it.</p>
        <p>Wishing you the best on what you build next.</p>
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
