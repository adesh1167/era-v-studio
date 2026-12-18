import nodemailer from "nodemailer";
import {
  buildEmailFooterText,
  escapeEmailHtml,
  renderEmailButton,
  renderEmailLayout,
  type OutputType,
} from "@retro-studio/shared";
import { workerConfig } from "../config";

export interface SendJobCompletedEmailInput {
  to: string;
  templateName: string;
  outputType: OutputType;
  dashboardUrl?: string;
  primaryMediaUrl?: string;
}

export interface EmailSendResult {
  sent: boolean;
  skipped?: boolean;
  transport: string;
}

function buildEmailContent(input: SendJobCompletedEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const isSelfiePack = input.outputType === "selfie_pack";
  const subject = isSelfiePack
    ? "Your Retro HD Selfie Pack is Ready!"
    : "Your Retro Game Clip is Ready!";

  const dashboardUrl = input.dashboardUrl || workerConfig.email.dashboardUrl;
  const supportEmail =
    process.env.SUPPORT_INBOX_EMAIL?.trim() ||
    workerConfig.email.fromAddress ||
    "support@eravstudio.com";
  const mediaLinkHtml = input.primaryMediaUrl
    ? `<p style="margin:16px 0 0;"><a href="${escapeEmailHtml(input.primaryMediaUrl)}" class="email-link" style="color:#d97706;text-decoration:underline;font-size:13px;">Direct Download Link</a></p>`
    : "";

  const bodyHtml = `
          <p class="email-text-secondary" style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#3f3f46;">
            Your <strong class="email-text-strong" style="color:#09090b;">${escapeEmailHtml(input.templateName)}</strong> generation has finished processing and is ready in your cloud gallery.
          </p>
          <p class="email-text-muted" style="margin:0 0 22px;font-size:13px;line-height:1.5;color:#71717a;">
            Finished exports are stored securely for 14 days. Download your files anytime from your dashboard.
          </p>
          ${renderEmailButton({
            href: dashboardUrl,
            label: "Open My Gallery",
          })}
          ${mediaLinkHtml}`.trim();

  const html = renderEmailLayout({
    eyebrow: "Era V Studio",
    heading: subject,
    bodyHtml,
    supportEmail,
  });

  const text = [
    subject,
    "",
    `Your ${input.templateName} generation has finished processing.`,
    `Open your gallery: ${dashboardUrl}`,
    input.primaryMediaUrl ? `Direct download: ${input.primaryMediaUrl}` : "",
    "",
    "Note: Finished exports remain in your cloud gallery for 14 days.",
    "",
    buildEmailFooterText({ supportEmail }),
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}

export class EmailService {
  async sendJobCompletedEmail(
    input: SendJobCompletedEmailInput
  ): Promise<EmailSendResult> {
    const to = input.to.trim();
    if (!to) {
      return { sent: false, skipped: true, transport: workerConfig.email.transport };
    }

    const { subject, html, text } = buildEmailContent(input);

    if (workerConfig.email.transport === "hostinger_php") {
      return this.sendViaHostingerPhp({ to, subject, html, text });
    }

    return this.sendViaSmtp({ to, subject, html, text });
  }

  private async sendViaSmtp(payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<EmailSendResult> {
    const { smtpHost, smtpPort, smtpUser, smtpPass, fromName, fromAddress } =
      workerConfig.email;

    if (!smtpUser || !smtpPass) {
      console.warn(
        "[email] SMTP_USER or SMTP_PASS is not configured; skipping notification email."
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

    const senderEmail = fromAddress || smtpUser;
    await transporter.sendMail({
      from: `"${fromName}" <${senderEmail}>`,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    });

    return { sent: true, transport: "smtp" };
  }

  private async sendViaHostingerPhp(payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<EmailSendResult> {
    const { hostingerMailerUrl, hostingerMailerSecret } = workerConfig.email;

    if (!hostingerMailerUrl || !hostingerMailerSecret) {
      console.warn(
        "[email] HOSTINGER_MAILER_URL or HOSTINGER_MAILER_SECRET is not configured; skipping notification email."
      );
      return { sent: false, skipped: true, transport: "hostinger_php" };
    }

    const response = await fetch(hostingerMailerUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Mailer-Secret": hostingerMailerSecret,
        Authorization: `Bearer ${hostingerMailerSecret}`,
      },
      body: JSON.stringify(payload),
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

    return { sent: true, transport: "hostinger_php" };
  }
}
