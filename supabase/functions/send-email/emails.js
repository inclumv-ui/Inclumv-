// IncluMV auth emails: one design for every kind of code email.
// Shared by the Supabase Send Email hook (index.ts) and the local preview test.


const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const KINDS = {
  signup: {
    subject: "Your IncluMV code",
    badge: ["New account", "#E3F1EA", "#17754F"],
    title: "Confirm your email",
    lead: (n) => `${n ? `Hi ${n}, welcome` : "Welcome"} to <b>IncluMV</b>. Type this code in the app to finish creating your account.`,
    tip: "Did not make an account? You can ignore this email.",
  },
  recovery: {
    subject: "Your IncluMV password code",
    badge: ["Password reset", "#FCEDE7", "#A4501B"],
    title: "Reset your password",
    lead: (n) => `${n ? `Hi ${n}, someone` : "Someone"} asked to reset the password for your <b>IncluMV</b> account. Type this code in the app, then choose a new password.`,
    tip: "Did not ask for this? Ignore this email. Your password stays the same.",
  },
  magiclink: {
    subject: "Your IncluMV sign-in code",
    badge: ["Sign in", "#EAF2F7", "#2D5B75"],
    title: "Sign in to IncluMV",
    lead: (n) => `${n ? `Hi ${n}, here` : "Here"} is your code to sign in to <b>IncluMV</b>.`,
    tip: "Did not try to sign in? You can ignore this email.",
  },
  email_change: {
    subject: "Confirm your new IncluMV email",
    badge: ["Email change", "#EAF2F7", "#2D5B75"],
    title: "Confirm your email change",
    lead: (n) => `${n ? `Hi ${n}, type` : "Type"} this code in <b>IncluMV</b> to confirm the change to your sign-in email.`,
    tip: "Did not ask to change your email? Change your password now.",
  },
  reauthentication: {
    subject: "Your IncluMV security code",
    badge: ["Security check", "#FFF4DB", "#8A5A00"],
    title: "Confirm it is you",
    lead: (n) => `${n ? `Hi ${n}, type` : "Type"} this code in <b>IncluMV</b> to continue.`,
    tip: "Did not ask for this? Change your password now.",
  },
  invite: {
    subject: "You are invited to IncluMV",
    badge: ["Invitation", "#E3F1EA", "#17754F"],
    title: "You are invited",
    lead: (n) => `${n ? `Hi ${n}, you` : "You"} have been invited to <b>IncluMV</b>. Type this code in the app to set up your account.`,
    tip: "Not expecting this? You can ignore this email.",
  },
};
KINDS.email = KINDS.magiclink;

export function kindOf(action) {
  return KINDS[action] ? action : "signup";
}

export function buildEmail({ action, token, name, school, logo = "cid:imvlogo" }) {
  const LOGO = logo;
  const k = KINDS[kindOf(action)];
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  const sch = String(school || "").trim();
  const [bText, bBg, bFg] = k.badge;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(k.title)}</title></head>
<body style="margin:0;padding:0;background:#E9EFF4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E9EFF4;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
<tr><td style="background:#123249;background-image:linear-gradient(135deg,#2D5B75 0%,#123249 60%,#061222 100%);border-radius:22px 22px 0 0;padding:26px 26px 24px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="48" style="width:48px;height:48px;background:#2D5B75;border-radius:14px;" align="center" valign="middle"><img src="${LOGO}" width="48" height="48" alt="" style="display:block;border:0;border-radius:14px;"></td>
<td style="padding-left:14px;font-family:Arial,Helvetica,sans-serif;"><div style="color:#ffffff;font-size:21px;font-weight:bold;">IncluMV</div><div style="color:#A9C4D4;font-size:12.5px;margin-top:2px;">${sch ? esc(sch) : "Inclusive Maldives"}</div></td>
</tr></table></td></tr>
<tr><td style="background:#ffffff;padding:30px 26px 6px;font-family:Arial,Helvetica,sans-serif;">
<span style="display:inline-block;background:${bBg};color:${bFg};font-size:12px;font-weight:bold;border-radius:999px;padding:5px 11px;">${esc(bText)}</span>
<h1 style="margin:14px 0 10px;font-size:24px;line-height:1.25;color:#0F172A;">${esc(k.title)}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.55;color:#475569;">${k.lead(esc(first))}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:#EEF4F8;border:1px solid #CFE0EA;border-radius:16px;padding:20px 10px;">
<div style="font-size:12px;color:#2D5B75;letter-spacing:1.5px;text-transform:uppercase;font-weight:bold;margin-bottom:8px;">Your code</div>
<div style="font-family:'Courier New',Courier,monospace;font-size:34px;font-weight:bold;letter-spacing:9px;color:#123249;">${esc(token)}</div>
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;"><tr>
<td width="26" valign="top" style="font-size:16px;line-height:1.4;">&#128274;</td>
<td style="font-size:13.5px;line-height:1.55;color:#64748B;font-family:Arial,Helvetica,sans-serif;">This code works for a short time and only once. Never share it, not even with your school admin.</td>
</tr></table>
</td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 22px 22px;padding:18px 26px 26px;font-family:Arial,Helvetica,sans-serif;">
<div style="border-top:1px solid #E2E8F0;padding-top:16px;font-size:12.5px;line-height:1.6;color:#94A3B8;">${esc(k.tip)}<br><span style="color:#64748B;font-weight:bold;">IncluMV</span> &middot; Special education app for Maldivian schools</div>
</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${k.title}\n\n${first ? `Hi ${first},\n\n` : ""}Your IncluMV code is: ${token}\n\nThis code works for a short time and only once. Never share it.\n\n${k.tip}\n\nIncluMV · Special education app for Maldivian schools`;
  return { subject: k.subject, html, text };
}
