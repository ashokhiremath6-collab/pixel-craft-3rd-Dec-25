import nodemailer from "nodemailer";
import { Resend } from "resend";
import { PAYMENT_EMAIL_TAG, paymentEmailReference } from "@shared/paymentEmailSearch";

const FROM_NAME = "Pixelcraft Designs";

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  return new Resend(key);
}

function createSmtpTransport() {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

// When using Resend without a verified custom domain, use their default onboarding sender.
// Once you verify your domain at resend.com/domains, set RESEND_FROM to your own address.
const FROM_ADDRESS =
  process.env.RESEND_FROM ||
  process.env.SMTP_FROM ||
  process.env.SMTP_USER ||
  "onboarding@resend.dev";

export const CANONICAL_PROD_URL = "https://pixelcraftdesigns.com";

export function getBaseUrl(req?: { protocol?: string; hostname?: string; get?: (header: string) => string | undefined }): string {
  const configured = process.env.APP_URL?.replace(/\/$/, "");
  if (configured && !/olympikdesign\.com/i.test(configured) && !/\.replit\.dev/i.test(configured)) {
    return configured;
  }
  const host = (req?.get?.("host") || req?.hostname || "").toLowerCase();
  const isReplitOrProdHost =
    host === "olympikdesign.com" ||
    host === "www.olympikdesign.com" ||
    host === "pixelcraftdesigns.com" ||
    host === "www.pixelcraftdesigns.com" ||
    host.endsWith(".replit.app") ||
    host.endsWith(".replit.dev");
  // Never hand out a private .replit.dev preview URL — it traps external users behind Replit's Google/Allow OAuth gate.
  if (isReplitOrProdHost || process.env.NODE_ENV === "production") {
    return CANONICAL_PROD_URL;
  }
  if (req?.protocol && host) return `${req.protocol}://${host}`;
  return CANONICAL_PROD_URL;
}

export async function sendMagicSignInEmail(to: string, magicUrl: string): Promise<void> {
  const subject = "Your 1-Click Sign-In Link — Pixelcraft Designs";
  const text = [
    "Hi,",
    "",
    "Tap the link below to sign straight into Pixelcraft Designs without a password:",
    "",
    magicUrl,
    "",
    "This link works once and expires in 30 minutes.",
    "If you didn't request this email, you can safely ignore it.",
  ].join("\n");
  const html = `
    <div style="background:#f4f6fa;padding:24px;font-family:Arial,sans-serif;color:#17243a">
      <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:12px;padding:28px;border:1px solid #e2e8f0">
        <div style="color:#073679;font-size:20px;font-weight:700;margin-bottom:12px">Pixelcraft Designs</div>
        <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a">Sign in with one tap</h2>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#334155">
          Tap the button below to open your workspace immediately — no password needed.
        </p>
        <p style="margin:0 0 24px">
          <a href="${magicUrl}" style="display:inline-block;background:#073679;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px">
            Sign in to Pixelcraft Designs
          </a>
        </p>
        <p style="margin:0 0 12px;font-size:12px;color:#64748b">
          This link works once and expires in 30 minutes. If the button doesn't open, copy and paste this link into your browser:
        </p>
        <p style="margin:0 0 16px;font-size:12px;word-break:break-all;color:#073679">${magicUrl}</p>
        <p style="margin:0;font-size:12px;color:#94a3b8">
          If you didn't ask for this link, you can safely ignore this email.
        </p>
      </div>
    </div>
  `;
  await sendEmail({ to, subject, html, text });
}

async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
  replyTo?: string;
  requireDelivery?: boolean;
}): Promise<void> {
  const senderName = opts.fromName || FROM_NAME;
  // 1. Try Resend first
  const resend = getResend();
  if (resend) {
    const { error } = await resend.emails.send({
      from: `${senderName} <${FROM_ADDRESS}>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: opts.attachments,
      replyTo: opts.replyTo,
    });
    if (error) throw new Error(`Resend error: ${error.message}`);
    return;
  }

  // 2. Fall back to SMTP
  const smtp = createSmtpTransport();
  if (smtp) {
    await smtp.sendMail({
      from: `"${senderName}" <${FROM_ADDRESS}>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: opts.attachments,
      replyTo: opts.replyTo,
    });
    return;
  }

  // 3. No email service configured — log to console only
  if (opts.requireDelivery) throw new Error("Email sending is not configured.");
  console.warn(
    "[EMAIL] No email service configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS). " +
      "Email not sent to: " + opts.to
  );
}

export async function sendDrawingPdfEmail(opts: {
  to: string; projectName: string; drawingTitle: string; revision: string;
  orgName: string; senderName: string; senderEmail?: string;
  message: string; filename: string; content: Buffer;
}) {
  const escape = (value: string) => value.replace(/[&<>"']/g, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
  const label = `${opts.projectName} — ${opts.drawingTitle} — Rev ${opts.revision}`.replace(/[\r\n]/g, " ");
  const details = `${opts.senderName} from ${opts.orgName} has sent you the attached drawing.`;
  await sendEmail({
    to: opts.to,
    subject: label,
    replyTo: opts.senderEmail,
    requireDelivery: true,
    attachments: [{ filename: opts.filename, content: opts.content }],
    text: `${label}\n\n${details}\n\n${opts.message}\n\nThe PDF is attached. No Pixelcraft account or Acrobat subscription is required.\n\nSent using Pixelcraft Designs.`,
    html: `<div style="background:#f4f6fa;padding:24px;font-family:Arial,sans-serif;color:#17243a">
      <div style="max-width:600px;margin:auto;background:white;border-radius:12px;padding:28px">
      <div style="color:#073679;font-size:20px;font-weight:bold">Pixelcraft Designs</div>
      <p style="color:#64748b">${escape(opts.orgName)}</p>
      <h2>${escape(opts.drawingTitle)}</h2>
      <p><strong>${escape(opts.projectName)}</strong> &middot; Revision ${escape(opts.revision)}</p>
      <p>${escape(details)}</p>
      ${opts.message ? `<p style="white-space:pre-wrap">${escape(opts.message)}</p>` : ""}
      <p><strong>Attached:</strong> ${escape(opts.filename)}</p>
      <p style="color:#64748b;font-size:13px">Open the attached PDF directly. No Pixelcraft account or Acrobat subscription is required.</p>
      </div></div>`,
  });
}

/**
 * Builds the HTML footer block that appears at the bottom of transactional emails.
 * Includes a link to manage preferences in Settings and an optional one-click unsubscribe link.
 */
function buildEmailFooter(opts: {
  baseUrl: string;
  unsubscribeToken?: string;
  notificationType?: string;
  orgName?: string;
}): { html: string; text: string } {
  const settingsUrl = `${opts.baseUrl}/settings`;
  const orgLine = opts.orgName
    ? `You're receiving this because you're an admin of <strong>${opts.orgName}</strong> on Pixelcraft Designs.`
    : `You're receiving this as a member of your organisation on Pixelcraft Designs.`;
  const orgLineText = opts.orgName
    ? `You're receiving this because you're an admin of ${opts.orgName} on Pixelcraft Designs.`
    : `You're receiving this as a member of your organisation on Pixelcraft Designs.`;

  let unsubscribeLinkHtml = "";
  let unsubscribeLinkText = "";
  if (opts.unsubscribeToken && opts.notificationType) {
    const params = new URLSearchParams({ token: opts.unsubscribeToken, type: opts.notificationType });
    const unsubscribeUrl = `${opts.baseUrl}/api/user/unsubscribe?${params.toString()}`;
    unsubscribeLinkHtml = ` &middot; <a href="${unsubscribeUrl}" style="color:#6e6e73;text-decoration:underline;">Unsubscribe from this type</a>`;
    unsubscribeLinkText = `\nUnsubscribe from this notification type: ${unsubscribeUrl}`;
  }

  const html = `
    <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e5e5e5;text-align:center;">
      <p style="color:#6e6e73;font-size:12px;line-height:1.5;margin:0 0 6px;">${orgLine}</p>
      <p style="color:#6e6e73;font-size:12px;margin:0;">
        <a href="${settingsUrl}" style="color:#6e6e73;text-decoration:underline;">Manage notification preferences</a>${unsubscribeLinkHtml}
      </p>
    </div>
  `;

  const text = `\n---\n${orgLineText}\nManage notification preferences: ${settingsUrl}${unsubscribeLinkText}`;

  return { html, text };
}

export async function sendPasswordResetEmail(
  email: string,
  token: string,
  baseUrl?: string
): Promise<void> {
  const resetUrl = `${baseUrl || getBaseUrl()}/reset-password?token=${token}`;

  await sendEmail({
    to: email,
    subject: "Reset your Pixelcraft Designs password",
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Reset your password</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            We received a request to reset the password for your account. Click the button below to choose a new password.
          </p>
          <a href="${resetUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
            Reset Password
          </a>
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email.
          </p>
        </div>
      </div>
    `,
    text: `Reset your Pixelcraft Designs password\n\nClick the link below to reset your password (expires in 1 hour):\n${resetUrl}\n\nIf you didn't request this, ignore this email.`,
  });
}

export async function sendInvitationEmail(
  email: string,
  invitedBy: string,
  orgName: string,
  role: string,
  token: string,
  baseUrl?: string,
  inviteMessage?: string,
  alreadyHasAccount?: boolean,
  rfqDocumentName?: string,
  rfqDocumentUrl?: string
): Promise<void> {
  const inviteUrl = `${baseUrl || getBaseUrl()}/invite/${token}`;

  const isVendor = role === 'vendor';
  const subjectLine = isVendor
    ? `Quote request from ${orgName}`
    : `You've been invited to join ${orgName} on Pixelcraft Designs`;

  const messageBlock = isVendor && inviteMessage
    ? `<div style="background:#f0f4ff;border-left:4px solid #0071e3;border-radius:0 8px 8px 0;padding:16px 20px;margin:16px 0;">
        <p style="color:#1d1d1f;font-size:14px;font-weight:600;margin:0 0 6px;">Quote request details</p>
        <p style="color:#3d3d3d;font-size:14px;line-height:1.6;margin:0;white-space:pre-line;">${inviteMessage}</p>
      </div>`
    : '';

  const documentBlock = isVendor && rfqDocumentUrl && rfqDocumentName
    ? `<div style="background:#f5f5f7;border-radius:8px;padding:12px 16px;margin:16px 0;display:flex;align-items:center;gap:12px;">
        <span style="font-size:20px;">📎</span>
        <div style="flex:1;min-width:0;">
          <p style="color:#1d1d1f;font-size:13px;font-weight:600;margin:0 0 2px;">Instructions document attached</p>
          <p style="color:#6e6e73;font-size:12px;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${rfqDocumentName}</p>
        </div>
        <a href="${rfqDocumentUrl}" style="flex-shrink:0;background:#0071e3;color:#fff;font-size:12px;font-weight:600;padding:6px 14px;border-radius:6px;text-decoration:none;">Download</a>
      </div>`
    : '';

  const bodyIntro = isVendor
    ? `<strong>${invitedBy}</strong> from <strong>${orgName}</strong> has sent you a quote request.`
    : `<strong>${invitedBy}</strong> has invited you to join <strong>${orgName}</strong> on Pixelcraft Designs as a <strong>${role}</strong>.`;

  const ctaLabel = isVendor
    ? (alreadyHasAccount ? 'Enter Portal' : 'Set Up Your Vendor Account')
    : 'Accept Invitation';

  const actionLine = isVendor
    ? (alreadyHasAccount
        ? 'Click the button below to enter your vendor portal and submit your quote. This link expires in 14 days.'
        : 'Click the button below to set up your account and submit your quote. This link expires in 14 days.')
    : 'Click the button below to get started. This link expires in 14 days.';

  // For vendor emails, show the studio name prominently; for internal invites, show Pixelcraft Designs branding
  const emailHeader = isVendor
    ? `<h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0 0 4px;">${orgName}</h1>
       <p style="font-size:12px;color:#6e6e73;margin:0;">Powered by Pixelcraft Designs</p>`
    : `<h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>`;

  await sendEmail({
    to: email,
    subject: subjectLine,
    fromName: isVendor ? orgName : FROM_NAME,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          ${emailHeader}
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">${isVendor ? 'Quote request' : "You're invited!"}</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 8px;">${bodyIntro}</p>
          ${messageBlock}
          ${documentBlock}
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            ${actionLine}
          </p>
          <a href="${inviteUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
            ${ctaLabel}
          </a>
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            If you weren't expecting this, you can safely ignore this email.
          </p>
        </div>
      </div>
    `,
    text: isVendor
      ? `Quote request from ${orgName}\n\n${invitedBy} from ${orgName} has sent you a quote request.${inviteMessage ? `\n\nDetails:\n${inviteMessage}` : ''}\n\n${alreadyHasAccount ? 'Enter your portal here' : 'Set up your account here'}:\n${inviteUrl}\n\nThis link expires in 14 days.`
      : `You've been invited to join ${orgName} on Pixelcraft Designs!\n\n${invitedBy} has invited you as a ${role}.\n\nAccept your invitation here:\n${inviteUrl}\n\nThis link expires in 14 days.`,
  });
}

export async function sendPaymentFailedEmail(
  email: string,
  orgName: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  console.info(`[EMAIL] Payment failed notification for ${email} (org: ${orgName})`);
  const base = opts?.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "paymentFailures",
    orgName,
  });
  await sendEmail({
    to: email,
    subject: `Action required: Payment failed for ${orgName} on Pixelcraft Designs`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Payment failed</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            We were unable to process your latest payment for <strong>${orgName}</strong>. Please update your payment method to avoid any interruption to your service.
          </p>
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            If you believe this is an error, please contact support.
          </p>
          ${footer.html}
        </div>
      </div>
    `,
    text: `Payment failed for ${orgName} on Pixelcraft Designs.\n\nWe were unable to process your latest payment. Please update your payment method to avoid any interruption to your service.${footer.text}`,
  });
}

export async function sendSubscriptionCancelledEmail(
  email: string,
  orgName: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  console.info(`[EMAIL] Subscription cancelled notification for ${email} (org: ${orgName})`);
  const base = opts?.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "planChanges",
    orgName,
  });
  await sendEmail({
    to: email,
    subject: `Your ${orgName} subscription has been cancelled`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Subscription cancelled</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            Your subscription for <strong>${orgName}</strong> has been cancelled. Your workspace has been moved to the free trial plan. You can resubscribe at any time to restore full access.
          </p>
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            If you did not request this cancellation, please contact support immediately.
          </p>
          ${footer.html}
        </div>
      </div>
    `,
    text: `Your ${orgName} subscription on Pixelcraft Designs has been cancelled.\n\nYour workspace has been moved to the free trial plan. You can resubscribe at any time to restore full access.${footer.text}`,
  });
}

export async function sendPlanChangedEmail(
  email: string,
  orgName: string,
  previousPlan: string,
  newPlan: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  const planLabel = (p: string) => p.charAt(0).toUpperCase() + p.slice(1);
  console.info(
    `[EMAIL] Plan change notification for ${email} (org: ${orgName}): ${previousPlan} -> ${newPlan}`
  );
  const base = opts?.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "planChanges",
    orgName,
  });
  await sendEmail({
    to: email,
    subject: `Your ${orgName} plan has been updated on Pixelcraft Designs`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Your plan has been updated</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 16px;">
            The subscription plan for <strong>${orgName}</strong> has been changed by a system administrator.
          </p>
          <table style="width:100%;border-collapse:collapse;margin:0 0 20px;">
            <tr>
              <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Previous plan</td>
              <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#1d1d1f;font-size:15px;font-weight:600;text-align:right;">${planLabel(previousPlan)}</td>
            </tr>
            <tr>
              <td style="padding:10px 12px;background:#e8f4fd;border-radius:0 0 8px 8px;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">New plan</td>
              <td style="padding:10px 12px;background:#e8f4fd;border-radius:0 0 8px 8px;color:#0071e3;font-size:15px;font-weight:600;text-align:right;">${planLabel(newPlan)}</td>
            </tr>
          </table>
          <p style="color:#6e6e73;font-size:13px;margin:0;">
            If you have questions about this change, please contact support.
          </p>
          ${footer.html}
        </div>
      </div>
    `,
    text: `Your plan for ${orgName} on Pixelcraft Designs has been updated.\n\nPrevious plan: ${planLabel(previousPlan)}\nNew plan: ${planLabel(newPlan)}\n\nIf you have questions, please contact support.${footer.text}`,
  });
}

function trialUrgencyPhrase(daysRemaining: number): string {
  if (daysRemaining === 0) return "expires today";
  if (daysRemaining === 1) return "expires tomorrow";
  return `expires in ${daysRemaining} days`;
}

async function sendTrialExpiryEmailCore(
  email: string,
  orgName: string,
  daysRemaining: number,
  logPrefix: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  const urgency = trialUrgencyPhrase(daysRemaining);
  console.info(
    `[EMAIL] ${logPrefix} for ${email} (org: ${orgName}): ${daysRemaining} day(s) remaining`
  );
  const base = opts?.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "trialExpiry",
    orgName,
  });
  await sendEmail({
    to: email,
    subject: `Your ${orgName} trial ${urgency} — upgrade to keep access`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Your trial ${urgency}</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 16px;">
            The free trial for <strong>${orgName}</strong> ${urgency}. After it ends, your workspace will be restricted to read-only access until you upgrade.
          </p>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            Upgrade now to keep full access to all your projects, team members, and files.
          </p>
          <p style="color:#6e6e73;font-size:13px;margin:0;">
            Log in to your workspace to upgrade your plan. If you have questions, please contact support.
          </p>
          ${footer.html}
        </div>
      </div>
    `,
    text: `Your ${orgName} trial on Pixelcraft Designs ${urgency}.\n\nAfter it ends, your workspace will be restricted to read-only access until you upgrade. Log in to your workspace to upgrade your plan.\n\nIf you have questions, please contact support.${footer.text}`,
  });
}

/** Stripe-webhook-triggered trial expiry email (fired by customer.subscription.trial_will_end). */
export async function sendTrialExpiryEmail(
  email: string,
  orgName: string,
  daysRemaining: number,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  return sendTrialExpiryEmailCore(email, orgName, daysRemaining, "Trial expiry warning (Stripe webhook)", opts);
}

/** Scheduled-job-triggered trial expiry warning email (fired by the daily expiry check job). */
export async function sendTrialExpiryWarningEmail(
  email: string,
  orgName: string,
  daysRemaining: number,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  return sendTrialExpiryEmailCore(email, orgName, daysRemaining, "Automated trial expiry warning", opts);
}

export async function sendInvitationAcceptedEmail(
  email: string,
  inviteeName: string,
  orgName: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  console.info(`[EMAIL] Invitation accepted notification for ${email} (invitee: ${inviteeName})`);
  const base = opts?.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "invitationAccepted",
  });

  await sendEmail({
    to: email,
    subject: `${inviteeName} has accepted your invitation to ${orgName}`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Invitation accepted</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            <strong>${inviteeName}</strong> has accepted your invitation and joined <strong>${orgName}</strong> on Pixelcraft Designs.
          </p>
          <p style="color:#6e6e73;font-size:13px;margin:0;">
            You can view your team members in the Settings page of your workspace.
          </p>
          ${footer.html}
        </div>
      </div>
    `,
    text: `${inviteeName} has accepted your invitation to ${orgName} on Pixelcraft Designs.\n\nYou can view your team members in the Settings page of your workspace.${footer.text}`,
  });
}

export async function sendProjectUpdateEmail(
  email: string,
  projectName: string,
  updatedBy: string,
  opts?: { unsubscribeToken?: string; baseUrl?: string }
): Promise<void> {
  console.info(`[EMAIL] Project update notification for ${email} (project: ${projectName})`);
  const base = opts?.baseUrl || getBaseUrl();
  const projectsUrl = `${base}/`;
  const footer = buildEmailFooter({
    baseUrl: base,
    unsubscribeToken: opts?.unsubscribeToken,
    notificationType: "projectUpdates",
  });

  await sendEmail({
    to: email,
    subject: `Project update: ${projectName} on Pixelcraft Designs`,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">A project has been updated</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            <strong>${projectName}</strong> has been updated by <strong>${updatedBy}</strong>. Log in to your workspace to view the latest changes.
          </p>
          <a href="${projectsUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
            View Project
          </a>
          ${footer.html}
        </div>
      </div>
    `,
    text: `${projectName} has been updated by ${updatedBy} on Pixelcraft Designs.\n\nLog in to view the latest changes: ${projectsUrl}${footer.text}`,
  });
}

export function paymentRequestEmailSubject(opts: {
  vendorName: string;
  amount: number;
  projectName?: string | null;
  requestId?: string;
}): string {
  const amount = `₹${opts.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `Pay ${opts.vendorName} · [${PAYMENT_EMAIL_TAG}] · ${amount}${opts.projectName ? ` · ${opts.projectName}` : ""}${opts.requestId ? ` · #${paymentEmailReference(opts.requestId)}` : ""} · ${FROM_NAME}`;
}

function paymentEmailSearchHelp(requestId?: string): { html: string; text: string } {
  const reference = requestId ? paymentEmailReference(requestId) : "";
  const text = `${reference ? `Request reference: #${reference}\n` : ""}Find this email later: search your inbox for "${PAYMENT_EMAIL_TAG}"${reference ? ` or "${reference}"` : ""}. Open this email's confirmation button to enter your UTR or GPay transaction ID.`;
  return {
    text,
    html: `<p style="font-size:13px;line-height:1.6;color:#3d3d3d;border-top:1px solid #ddd;padding-top:12px;">${reference ? `<strong>Request reference: #${reference}</strong><br>` : ""}Find this email later: search your inbox for <strong>${PAYMENT_EMAIL_TAG}</strong>${reference ? ` or <strong>${reference}</strong>` : ""}.<br>Open this email's confirmation button to enter your UTR or GPay transaction ID.</p>`,
  };
}

function paymentPurposeEmailContent(description: string, remarks?: string | null) {
  const entities: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  };
  const escape = (value: string) => value.replace(/[&<>"']/g, char => entities[char]);
  const row = (label: string, value: string) => `<tr>
    <td colspan="2" style="padding:12px;background:#f5f5f7;color:#3d3d3d;font-size:14px;">
      <strong>${label}</strong>
      <div style="margin-top:5px;overflow-wrap:anywhere;word-break:break-word;">${escape(value).replace(/\r\n|\r|\n/g, "<br>")}</div>
    </td>
  </tr>`;
  const hasRemarks = Boolean(remarks?.trim());
  return {
    html: row("Purpose of payment", description) + (hasRemarks ? row("Payment terms / remarks", remarks!) : ""),
    text: `Purpose of payment: ${description}${hasRemarks ? `\nPayment terms / remarks: ${remarks}` : ""}`,
  };
}

export async function sendPaymentRequestEmail(opts: {
  toEmails: string[];
  recipientName: string;
  vendorName: string;
  amount: number;
  description: string;
  remarks?: string | null;
  paymentMethod?: string | null;
  gpayNumber?: string | null;
  bankName?: string | null;
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  projectName?: string | null;
  requestId?: string;
  tokenLink: string;
  studioName?: string | null;
}): Promise<void> {
  const amountFormatted = `₹${opts.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isGpay = opts.paymentMethod === 'gpay' || opts.paymentMethod === 'upi';
  const hasBankDetails = !isGpay && (opts.bankName || opts.accountNumber || opts.ifscCode);

  const bankBlock = isGpay && opts.gpayNumber ? `
    <div style="background:#f5f5f7;border-radius:10px;padding:16px 20px;margin:16px 0;">
      <p style="font-size:13px;font-weight:600;color:#6e6e73;text-transform:uppercase;letter-spacing:.5px;margin:0 0 10px;">GPay / UPI</p>
      <p style="margin:0;font-size:14px;color:#1d1d1f;"><strong>GPay / UPI Number:</strong> ${opts.gpayNumber}</p>
    </div>` : hasBankDetails ? `
    <div style="background:#f5f5f7;border-radius:10px;padding:16px 20px;margin:16px 0;">
      <p style="font-size:13px;font-weight:600;color:#6e6e73;text-transform:uppercase;letter-spacing:.5px;margin:0 0 10px;">Bank Details</p>
      ${opts.accountHolderName ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Account Holder:</strong> ${opts.accountHolderName}</p>` : ""}
      ${opts.bankName ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Bank:</strong> ${opts.bankName}</p>` : ""}
      ${opts.accountNumber ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Account No:</strong> ${opts.accountNumber}</p>` : ""}
      ${opts.ifscCode ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>IFSC:</strong> ${opts.ifscCode}</p>` : ""}
      ${opts.branch ? `<p style="margin:0;font-size:14px;color:#1d1d1f;"><strong>Branch:</strong> ${opts.branch}</p>` : ""}
    </div>` : "";

  const bankTextBlock = isGpay && opts.gpayNumber
    ? `\nGPay / UPI Number: ${opts.gpayNumber}\n`
    : hasBankDetails ? `\nBank Details:\n${opts.accountHolderName ? `Account Holder: ${opts.accountHolderName}\n` : ""}${opts.bankName ? `Bank: ${opts.bankName}\n` : ""}${opts.accountNumber ? `Account No: ${opts.accountNumber}\n` : ""}${opts.ifscCode ? `IFSC: ${opts.ifscCode}\n` : ""}${opts.branch ? `Branch: ${opts.branch}\n` : ""}` : "";

  const studioLabel = opts.studioName || "Pixelcraft Designs";
  const subject = paymentRequestEmailSubject(opts);
  const purpose = paymentPurposeEmailContent(opts.description, opts.remarks);

  for (const to of opts.toEmails) {
    console.info(`[EMAIL] Payment request to ${to}: ${amountFormatted} for ${opts.vendorName}`);
    await sendEmail({
      to,
      subject,
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
          <div style="text-align:center;margin-bottom:24px;">
            <h1 style="font-size:20px;font-weight:700;color:#1d1d1f;margin:0;letter-spacing:-0.3px;">${studioLabel}</h1>
          </div>
          <div style="background:#fff;border-radius:12px;padding:28px;">
            <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Payment request: ${opts.vendorName}</h2>
            <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 16px;">
              Hi ${opts.recipientName}, a payment request has been raised. Please transfer the amount below to the vendor${opts.projectName ? ` for project <strong>${opts.projectName}</strong>` : ""} and click the button to confirm once done.
            </p>
            <table style="width:100%;border-collapse:collapse;margin:0 0 16px;">
              <tr>
                <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Vendor</td>
                <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#1d1d1f;font-size:15px;font-weight:600;text-align:right;">${opts.vendorName}</td>
              </tr>
              <tr>
                <td style="padding:10px 12px;background:#e8f4fd;border-radius:0;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Amount</td>
                <td style="padding:10px 12px;background:#e8f4fd;border-radius:0;color:#0071e3;font-size:18px;font-weight:700;text-align:right;">${amountFormatted}</td>
              </tr>
              ${purpose.html}
            </table>
            ${bankBlock}
            ${isGpay ? `<p style="font-size:13px;color:#3d3d3d;">If the vendor has a GPay QR code on file, open the payment link below to scan it.</p>` : ""}
            <p style="color:#3d3d3d;font-size:14px;line-height:1.6;margin:0 0 20px;">
              After completing the transfer, click the button below to confirm the payment — no login required.
            </p>
            <a href="${opts.tokenLink}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
              Confirm Payment Made
            </a>
            ${paymentEmailSearchHelp(opts.requestId).html}
            <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
              This is a record of a payment request created in ${studioLabel} on ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })} IST.
            </p>
          </div>
        </div>
      `,
      text: `Payment request raised — ${studioLabel}\n\nHi ${opts.recipientName},\n\nA payment request has been raised.\n\nVendor: ${opts.vendorName}\nAmount: ${amountFormatted}\n${purpose.text}${opts.projectName ? `\nProject: ${opts.projectName}` : ""}${bankTextBlock}\n\nAfter making the transfer, confirm it here (no login required):\n${opts.tokenLink}\n\n${paymentEmailSearchHelp(opts.requestId).text}`,
    });
  }
}

export async function sendPaymentRequestClientEmail(opts: {
  toEmail: string;
  clientName: string;
  vendorName: string;
  amount: number;
  description: string;
  remarks?: string | null;
  paymentMethod?: string | null;
  gpayNumber?: string | null;
  bankName?: string | null;
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  projectName?: string | null;
  requestId?: string;
  tokenLink: string;
  studioName?: string | null;
}): Promise<void> {
  const amountFormatted = `₹${opts.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isGpay = opts.paymentMethod === 'gpay' || opts.paymentMethod === 'upi';
  const hasBankDetails = !isGpay && (opts.bankName || opts.accountNumber || opts.ifscCode);

  const bankBlock = isGpay && opts.gpayNumber ? `
    <div style="background:#f5f5f7;border-radius:10px;padding:16px 20px;margin:16px 0;">
      <p style="font-size:13px;font-weight:600;color:#6e6e73;text-transform:uppercase;letter-spacing:.5px;margin:0 0 10px;">GPay / UPI</p>
      <p style="margin:0;font-size:14px;color:#1d1d1f;"><strong>GPay / UPI Number:</strong> ${opts.gpayNumber}</p>
    </div>` : hasBankDetails ? `
    <div style="background:#f5f5f7;border-radius:10px;padding:16px 20px;margin:16px 0;">
      <p style="font-size:13px;font-weight:600;color:#6e6e73;text-transform:uppercase;letter-spacing:.5px;margin:0 0 10px;">Bank Details</p>
      ${opts.accountHolderName ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Account Holder:</strong> ${opts.accountHolderName}</p>` : ""}
      ${opts.bankName ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Bank:</strong> ${opts.bankName}</p>` : ""}
      ${opts.accountNumber ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>Account No:</strong> ${opts.accountNumber}</p>` : ""}
      ${opts.ifscCode ? `<p style="margin:0 0 5px;font-size:14px;color:#1d1d1f;"><strong>IFSC:</strong> ${opts.ifscCode}</p>` : ""}
      ${opts.branch ? `<p style="margin:0;font-size:14px;color:#1d1d1f;"><strong>Branch:</strong> ${opts.branch}</p>` : ""}
    </div>` : "";

  const bankTextBlock = isGpay && opts.gpayNumber
    ? `\nGPay / UPI Number: ${opts.gpayNumber}\n`
    : hasBankDetails ? `\nBank Details:\n${opts.accountHolderName ? `Account Holder: ${opts.accountHolderName}\n` : ""}${opts.bankName ? `Bank: ${opts.bankName}\n` : ""}${opts.accountNumber ? `Account No: ${opts.accountNumber}\n` : ""}${opts.ifscCode ? `IFSC: ${opts.ifscCode}\n` : ""}${opts.branch ? `Branch: ${opts.branch}\n` : ""}` : "";

  const studioLabel = opts.studioName || "Your Designer";
  const subject = paymentRequestEmailSubject(opts);
  const purpose = paymentPurposeEmailContent(opts.description, opts.remarks);

  console.info(`[EMAIL] Payment request (client copy) to ${opts.toEmail}: ${amountFormatted} for ${opts.vendorName}`);
  await sendEmail({
    to: opts.toEmail,
    subject,
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:20px;font-weight:700;color:#1d1d1f;margin:0;letter-spacing:-0.3px;">${studioLabel}</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Payment request: ${opts.vendorName}</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 16px;">
            Hi ${opts.clientName}, your designer has raised a payment request. Please transfer the amount below to the vendor${opts.projectName ? ` for project <strong>${opts.projectName}</strong>` : ""}.
          </p>
          <table style="width:100%;border-collapse:collapse;margin:0 0 16px;">
            <tr>
              <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Vendor</td>
              <td style="padding:10px 12px;background:#f5f5f7;border-radius:8px 8px 0 0;color:#1d1d1f;font-size:15px;font-weight:600;text-align:right;">${opts.vendorName}</td>
            </tr>
            <tr>
              <td style="padding:10px 12px;background:#e8f4fd;border-radius:0;color:#6e6e73;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.5px;">Amount</td>
              <td style="padding:10px 12px;background:#e8f4fd;border-radius:0;color:#0071e3;font-size:18px;font-weight:700;text-align:right;">${amountFormatted}</td>
            </tr>
            ${purpose.html}
          </table>
          ${bankBlock}
          ${isGpay ? `<p style="font-size:13px;color:#3d3d3d;">Open the payment link below to view the vendor's GPay QR code (if available).</p>` : ""}
          <p style="color:#3d3d3d;font-size:14px;line-height:1.6;margin:0 0 20px;">
            After completing the payment, click the button below to confirm your transfer — no login required.
          </p>
          <a href="${opts.tokenLink}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
            View &amp; Confirm Payment
          </a>
          ${paymentEmailSearchHelp(opts.requestId).html}
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            Request raised on ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })} IST. If you have any questions, please contact your designer directly.
          </p>
        </div>
      </div>
    `,
    text: `Payment request from ${studioLabel}\n\nHi ${opts.clientName},\n\nYour designer has raised a payment request.\n\nVendor: ${opts.vendorName}\nAmount: ${amountFormatted}\n${purpose.text}${opts.projectName ? `\nProject: ${opts.projectName}` : ""}${bankTextBlock}\n\nAfter making the payment, confirm it here (no login required):\n${opts.tokenLink}\n\n${paymentEmailSearchHelp(opts.requestId).text}`,
  });
}

export async function sendDrawingForReviewEmail(opts: {
  toEmails: string[];
  drawingTitle: string;
  revisionLetter: string;
  projectName: string;
  portalUrl: string;
  baseUrl?: string;
}): Promise<void> {
  const base = opts.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({ baseUrl: base });
  for (const to of opts.toEmails) {
    console.info(`[EMAIL] Drawing for_review to ${to}: ${opts.drawingTitle} Rev ${opts.revisionLetter}`);
    await sendEmail({
      to,
      subject: `New drawing ready for your review — ${opts.drawingTitle}, ${opts.projectName}`,
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
          <div style="text-align:center;margin-bottom:24px;">
            <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
          </div>
          <div style="background:#fff;border-radius:12px;padding:28px;">
            <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Drawing ready for review</h2>
            <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 8px;">
              A new revision of <strong>${opts.drawingTitle}</strong> (Revision ${opts.revisionLetter}) is ready for your review on <strong>${opts.projectName}</strong>.
            </p>
            <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
              Please log in to your client portal to view and approve the drawing.
            </p>
            <a href="${opts.portalUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
              View Drawing
            </a>
            ${footer.html}
          </div>
        </div>
      `,
      text: `New drawing ready for review\n\n${opts.drawingTitle} (Revision ${opts.revisionLetter}) is ready for your review on ${opts.projectName}.\n\nLog in to view and approve it here:\n${opts.portalUrl}${footer.text}`,
    });
  }
}

export async function sendNewRenderEmail(opts: {
  toEmails: string[];
  projectName: string;
  portalUrl: string;
  baseUrl?: string;
}): Promise<void> {
  const base = opts.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({ baseUrl: base });
  for (const to of opts.toEmails) {
    console.info(`[EMAIL] New render notification to ${to}: project ${opts.projectName}`);
    await sendEmail({
      to,
      subject: `New render available — ${opts.projectName}`,
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
          <div style="text-align:center;margin-bottom:24px;">
            <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
          </div>
          <div style="background:#fff;border-radius:12px;padding:28px;">
            <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">New render available</h2>
            <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
              A new render has been added to your project <strong>${opts.projectName}</strong>. Log in to your client portal to view it.
            </p>
            <a href="${opts.portalUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
              View Renders
            </a>
            ${footer.html}
          </div>
        </div>
      `,
      text: `New render available for ${opts.projectName}.\n\nA new render has been added to your project. View it here:\n${opts.portalUrl}${footer.text}`,
    });
  }
}

export async function sendDrawingApprovedEmail(opts: {
  toEmails: string[];
  drawingTitle: string;
  clientName: string;
  projectName: string;
  adminUrl: string;
  baseUrl?: string;
}): Promise<void> {
  const base = opts.baseUrl || getBaseUrl();
  const footer = buildEmailFooter({ baseUrl: base });
  for (const to of opts.toEmails) {
    console.info(`[EMAIL] Drawing approved notification to ${to}: ${opts.drawingTitle} by ${opts.clientName}`);
    await sendEmail({
      to,
      subject: `${opts.clientName} approved ${opts.drawingTitle}`,
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
          <div style="text-align:center;margin-bottom:24px;">
            <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
          </div>
          <div style="background:#fff;border-radius:12px;padding:28px;">
            <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Drawing approved</h2>
            <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
              <strong>${opts.clientName}</strong> has approved <strong>${opts.drawingTitle}</strong> on project <strong>${opts.projectName}</strong>.
            </p>
            <a href="${opts.adminUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
              View in Workspace
            </a>
            ${footer.html}
          </div>
        </div>
      `,
      text: `Drawing approved\n\n${opts.clientName} has approved ${opts.drawingTitle} on project ${opts.projectName}.\n\nView it here:\n${opts.adminUrl}${footer.text}`,
    });
  }
}

export async function sendVerificationEmail(
  email: string,
  token: string,
  baseUrl?: string
): Promise<void> {
  const verifyUrl = `${baseUrl || getBaseUrl()}/api/auth/verify-email/${token}`;

  await sendEmail({
    to: email,
    subject: "Verify your Pixelcraft Designs account",
    html: `
      <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f5f5f7;border-radius:16px;">
        <div style="text-align:center;margin-bottom:24px;">
          <h1 style="font-size:22px;font-weight:700;color:#1d1d1f;margin:0;">Pixelcraft Designs</h1>
        </div>
        <div style="background:#fff;border-radius:12px;padding:28px;">
          <h2 style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 12px;">Verify your email</h2>
          <p style="color:#3d3d3d;font-size:15px;line-height:1.6;margin:0 0 20px;">
            Welcome to Pixelcraft Designs! Click the button below to verify your email address and activate your account.
          </p>
          <a href="${verifyUrl}" style="display:inline-block;background:#0071e3;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">
            Verify Email
          </a>
          <p style="color:#6e6e73;font-size:13px;margin:20px 0 0;">
            If you didn't create an account, you can safely ignore this email.
          </p>
        </div>
      </div>
    `,
    text: `Welcome to Pixelcraft Designs!\n\nVerify your email address by visiting:\n${verifyUrl}\n\nIf you didn't create an account, ignore this email.`,
  });
}

export async function sendBugReportEmail(opts: {
  reporterName: string;
  reporterEmail: string;
  orgName: string;
  category: string;
  description: string;
  pageUrl: string;
}): Promise<void> {
  const supportEmail =
    process.env.SUPPORT_EMAIL ||
    process.env.RESEND_FROM ||
    "noreply@pixelcraftdesigns.com";

  const categoryLabel: Record<string, string> = {
    ui: "UI / Display issue",
    feature: "Feature not working",
    data: "Wrong or missing data",
    performance: "Slow or unresponsive",
    email: "Email not received",
    other: "Other",
  };

  await sendEmail({
    to: supportEmail,
    subject: `Bug report: ${categoryLabel[opts.category] ?? opts.category} — ${opts.orgName}`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f9f9f9;">
        <div style="background:#fff;border-radius:8px;padding:32px;border:1px solid #e5e5e5;">
          <h2 style="color:#cc0000;margin:0 0 8px;">🐛 Bug Report</h2>
          <p style="color:#555;margin:0 0 24px;font-size:14px;">Submitted via the in-app bug report form</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:8px 0;color:#888;width:140px;">Reporter</td><td style="padding:8px 0;color:#111;font-weight:500;">${opts.reporterName}</td></tr>
            <tr><td style="padding:8px 0;color:#888;">Email</td><td style="padding:8px 0;color:#111;">${opts.reporterEmail}</td></tr>
            <tr><td style="padding:8px 0;color:#888;">Studio</td><td style="padding:8px 0;color:#111;">${opts.orgName}</td></tr>
            <tr><td style="padding:8px 0;color:#888;">Category</td><td style="padding:8px 0;color:#111;">${categoryLabel[opts.category] ?? opts.category}</td></tr>
            <tr><td style="padding:8px 0;color:#888;vertical-align:top;">Page</td><td style="padding:8px 0;color:#0055cc;word-break:break-all;">${opts.pageUrl}</td></tr>
          </table>
          <div style="margin-top:20px;padding:16px;background:#fff8f8;border:1px solid #ffd5d5;border-radius:6px;">
            <p style="margin:0;color:#333;font-size:14px;line-height:1.6;white-space:pre-wrap;">${opts.description}</p>
          </div>
        </div>
      </div>
    `,
    text: `Bug Report\n\nReporter: ${opts.reporterName} <${opts.reporterEmail}>\nStudio: ${opts.orgName}\nCategory: ${categoryLabel[opts.category] ?? opts.category}\nPage: ${opts.pageUrl}\n\nDescription:\n${opts.description}`,
  });
}
