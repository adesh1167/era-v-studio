import nodemailer from "nodemailer";
import {
  buildEmailFooterText,
  escapeEmailHtml,
  renderEmailButton,
  renderEmailLayout,
} from "@retro-studio/shared";

export interface SendContactEmailInput {
  ticketId: string;
  userId: string;
  userName: string;
  userEmail: string;
  issueLabel: string;
  message: string;
  isFollowUp?: boolean;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
}

export interface SendSupportReplyEmailInput {
  ticketId: string;
  userName: string;
  userEmail: string;
  issueLabel: string;
  statusLabel: string;
  adminReply: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
}

export interface ContactEmailResult {
  sent: boolean;
  skipped?: boolean;
  transport: "smtp" | "hostinger_php";
  messageId?: string;
}

export function buildTicketEmailMessageId(
  ticketId: string,
  suffix?: string
): string {
  const fromAddress = (
    process.env.EMAIL_FROM_ADDRESS ||
    process.env.SMTP_USER ||
    "noreply@eravstudio.com"
  ).trim();
  const domain = fromAddress.includes("@")
    ? fromAddress.split("@")[1]
    : "eravstudio.com";
  const safeTicket = ticketId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeSuffix = suffix
    ? `.${suffix.replace(/[^a-zA-Z0-9_-]/g, "")}`
    : "";
  return `<ticket-${safeTicket}${safeSuffix}@${domain}>`;
}

function buildContactEmailContent(input: SendContactEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const shortRef = input.ticketId.slice(0, 8).toUpperCase();
  const baseSubject = `[Era V Studio Support #${shortRef}] ${input.issueLabel}`;
  const subject = input.isFollowUp ? `Re: ${baseSubject}` : baseSubject;
  const escapedMessage = escapeEmailHtml(input.message).replace(/\r?\n/g, "<br />");
  const heading = input.isFollowUp
    ? `New Reply on #${shortRef}: ${input.issueLabel}`
    : input.issueLabel;
  const supportInbox = (
    process.env.SUPPORT_INBOX_EMAIL ||
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    "support@eravstudio.com"
  ).trim();

  const bodyHtml = `
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:20px;border-collapse:collapse;">
            <tr>
              <td class="email-text-muted" style="padding:6px 0;font-size:12px;color:#71717a;width:110px;">Ticket ID</td>
              <td class="email-text" style="padding:6px 0;font-size:13px;color:#18181b;font-family:monospace;">#${escapeEmailHtml(shortRef)} (${escapeEmailHtml(input.ticketId)})</td>
            </tr>
            <tr>
              <td class="email-text-muted" style="padding:6px 0;font-size:12px;color:#71717a;">Account Name</td>
              <td class="email-text" style="padding:6px 0;font-size:13px;color:#18181b;">${escapeEmailHtml(input.userName)}</td>
            </tr>
            <tr>
              <td class="email-text-muted" style="padding:6px 0;font-size:12px;color:#71717a;">Account Email</td>
              <td class="email-accent" style="padding:6px 0;font-size:13px;color:#b45309;">${escapeEmailHtml(input.userEmail)}</td>
            </tr>
            <tr>
              <td class="email-text-muted" style="padding:6px 0;font-size:12px;color:#71717a;">User UID</td>
              <td class="email-text-secondary" style="padding:6px 0;font-size:12px;color:#3f3f46;font-family:monospace;">${escapeEmailHtml(input.userId)}</td>
            </tr>
          </table>
          <div class="email-panel" style="padding:16px;border-radius:12px;background-color:#f4f4f5;border:1px solid #e4e4e7;">
            <p class="email-text-muted" style="margin:0 0 8px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#71717a;">${input.isFollowUp ? "Customer Follow-Up" : "Message"}</p>
            <p class="email-text" style="margin:0;font-size:14px;line-height:1.65;color:#18181b;">${escapedMessage}</p>
          </div>
          <p class="email-text-muted" style="margin:16px 0 0;font-size:12px;color:#71717a;">
            Reply in /admin/support to update the in-app thread and email ${escapeEmailHtml(input.userName)}, or reply directly to this email.
          </p>`.trim();

  const html = renderEmailLayout({
    eyebrow: "Era V Studio Support",
    heading,
    bodyHtml,
    supportEmail: supportInbox,
  });

  const text = [
    input.isFollowUp
      ? `Era V Studio Support — Customer Follow-Up (#${shortRef})`
      : `Era V Studio Support Request (#${shortRef})`,
    `Ticket ID: ${input.ticketId}`,
    `Issue: ${input.issueLabel}`,
    `Account Name: ${input.userName}`,
    `Account Email: ${input.userEmail}`,
    `User UID: ${input.userId}`,
    "",
    input.isFollowUp ? "Follow-Up Message:" : "Message:",
    input.message,
    "",
    buildEmailFooterText({ supportEmail: supportInbox }),
  ].join("\n");

  return { subject, html, text };
}

async function sendMailPayload(params: {
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
}): Promise<ContactEmailResult> {
  const transport: "smtp" | "hostinger_php" =
    process.env.EMAIL_TRANSPORT?.trim().toLowerCase() === "hostinger_php"
      ? "hostinger_php"
      : "smtp";

  if (!params.to) {
    return { sent: false, skipped: true, transport };
  }

  if (transport === "hostinger_php") {
    const mailerUrl = process.env.HOSTINGER_MAILER_URL?.trim() || "";
    const mailerSecret = process.env.HOSTINGER_MAILER_SECRET?.trim() || "";

    if (!mailerUrl || !mailerSecret) {
      console.warn(
        "[contact] HOSTINGER_MAILER_URL or HOSTINGER_MAILER_SECRET is not configured; skipping email delivery."
      );
      return { sent: false, skipped: true, transport: "hostinger_php" };
    }

    const response = await fetch(mailerUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Mailer-Secret": mailerSecret,
        Authorization: `Bearer ${mailerSecret}`,
      },
      body: JSON.stringify({
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `Hostinger PHP mailer returned ${response.status}: ${errorText.slice(0, 300)}`
      );
    }

    const json = (await response.json().catch(() => null)) as {
      success?: boolean;
      error?: string;
    } | null;

    if (!json?.success) {
      throw new Error(
        `Hostinger PHP mailer failed: ${json?.error ?? "Unexpected response"}`
      );
    }

    return { sent: true, transport: "hostinger_php", messageId: params.messageId };
  }

  const smtpHost = (process.env.SMTP_HOST || "smtp.hostinger.com").trim();
  const smtpPort = Number.parseInt(process.env.SMTP_PORT || "465", 10) || 465;
  const smtpUser = (process.env.SMTP_USER || "").trim();
  const smtpPass = (process.env.SMTP_PASS || "").trim();
  const fromName = (process.env.EMAIL_FROM_NAME || "Era V Studio").trim();
  const fromAddress = (process.env.EMAIL_FROM_ADDRESS || smtpUser).trim();

  if (!smtpUser || !smtpPass || !fromAddress) {
    console.warn(
      "[contact] SMTP_USER or SMTP_PASS is not configured; skipping email delivery."
    );
    return { sent: false, skipped: true, transport: "smtp" };
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });

  const cleanRefs = (params.references ?? []).filter(Boolean);

  const info = await transporter.sendMail({
    from: `"${fromName}" <${fromAddress}>`,
    to: params.to,
    replyTo: params.replyTo,
    subject: params.subject,
    html: params.html,
    text: params.text,
    messageId: params.messageId,
    inReplyTo: params.inReplyTo,
    references: cleanRefs.length > 0 ? cleanRefs : undefined,
  });

  return {
    sent: true,
    transport: "smtp",
    messageId: info.messageId || params.messageId,
  };
}

export async function sendContactEmail(
  input: SendContactEmailInput
): Promise<ContactEmailResult> {
  const recipient = (
    process.env.SUPPORT_INBOX_EMAIL ||
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    process.env.SMTP_USER ||
    ""
  ).trim();

  if (!recipient) {
    console.warn(
      "[contact] SUPPORT_INBOX_EMAIL / NEXT_PUBLIC_SUPPORT_EMAIL is not configured; skipping email delivery."
    );
    return { sent: false, skipped: true, transport: "smtp" };
  }

  const { subject, html, text } = buildContactEmailContent(input);
  const messageId =
    input.messageId ||
    buildTicketEmailMessageId(
      input.ticketId,
      input.isFollowUp ? `u${Date.now()}` : "root"
    );

  return sendMailPayload({
    to: recipient,
    replyTo: input.userEmail
      ? `"${input.userName.replace(/"/g, "")}" <${input.userEmail}>`
      : undefined,
    subject,
    html,
    text,
    messageId,
    inReplyTo: input.inReplyTo,
    references: input.references,
  });
}

function buildSupportReplyEmailContent(input: SendSupportReplyEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const shortRef = input.ticketId.slice(0, 8).toUpperCase();
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://eravstudio.com"
  ).replace(/\/+$/, "");
  const supportUrl = `${appUrl}/support`;
  const supportInbox = (
    process.env.SUPPORT_INBOX_EMAIL ||
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    "support@eravstudio.com"
  ).trim();

  const subject = `Re: [Era V Studio Support #${shortRef}] ${input.issueLabel}`;
  const escapedReply = escapeEmailHtml(input.adminReply).replace(/\r?\n/g, "<br />");

  const bodyHtml = `
          <p class="email-text-secondary" style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#3f3f46;">
            Hi <strong class="email-text-strong" style="color:#09090b;">${escapeEmailHtml(input.userName)}</strong>,
          </p>
          <p class="email-text-secondary" style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#3f3f46;">
            Our support team replied to your <strong class="email-text-strong" style="color:#09090b;">${escapeEmailHtml(input.issueLabel)}</strong> request. Current status: <strong class="email-accent" style="color:#b45309;">${escapeEmailHtml(input.statusLabel)}</strong>.
          </p>
          <div class="email-panel" style="padding:16px;border-radius:12px;background-color:#f4f4f5;border:1px solid #e4e4e7;">
            <p class="email-accent" style="margin:0 0 8px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#b45309;font-weight:700;">Support Reply</p>
            <p class="email-text" style="margin:0;font-size:14px;line-height:1.65;color:#18181b;">${escapedReply}</p>
          </div>
          <p style="margin:22px 0 0;">
            ${renderEmailButton({
              href: supportUrl,
              label: "Reply in Support Thread",
              uppercase: true,
            })}
          </p>
          <p class="email-text-muted" style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#71717a;">
            You can reply directly in your Support page thread, or reply to this email (${escapeEmailHtml(supportInbox)}).
          </p>`.trim();

  const html = renderEmailLayout({
    eyebrow: "Era V Studio Support",
    heading: `Update on Your Support Ticket (#${shortRef})`,
    bodyHtml,
    supportEmail: supportInbox,
  });

  const text = [
    `Era V Studio Support — Ticket #${shortRef}`,
    `Issue: ${input.issueLabel}`,
    `Status: ${input.statusLabel}`,
    "",
    `Hi ${input.userName},`,
    "",
    "Support Reply:",
    input.adminReply,
    "",
    `Reply in your Support thread: ${supportUrl}`,
    `Or reply directly to this email (${supportInbox}).`,
    "",
    buildEmailFooterText({ supportEmail: supportInbox }),
  ].join("\n");

  return { subject, html, text };
}

export async function sendSupportReplyEmail(
  input: SendSupportReplyEmailInput
): Promise<ContactEmailResult> {
  const recipient = input.userEmail.trim();
  if (!recipient) {
    return { sent: false, skipped: true, transport: "smtp" };
  }

  const fromName = (process.env.EMAIL_FROM_NAME || "Era V Studio").trim();
  const supportInbox = (
    process.env.SUPPORT_INBOX_EMAIL ||
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    "support@eravstudio.com"
  ).trim();

  const { subject, html, text } = buildSupportReplyEmailContent(input);
  const messageId =
    input.messageId || buildTicketEmailMessageId(input.ticketId, `a${Date.now()}`);

  return sendMailPayload({
    to: recipient,
    replyTo: supportInbox
      ? `"${fromName} Support" <${supportInbox}>`
      : undefined,
    subject,
    html,
    text,
    messageId,
    inReplyTo: input.inReplyTo,
    references: input.references,
  });
}
