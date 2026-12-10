import nodemailer from "nodemailer";
import type { OutputType } from "@retro-studio/shared";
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
  const mediaLinkHtml = input.primaryMediaUrl
    ? `<p style="margin: 16px 0 0;"><a href="${escapeHtml(input.primaryMediaUrl)}" style="color: #00e5ff; text-decoration: underline;">Direct Download Link</a></p>`
    : "";

  const html = `
<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#07070d;color:#f4f4f8;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#0f0f1a;border:1px solid #26263d;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 16px;background:linear-gradient(135deg,#ff2e93,#ff7a18 55%,#00e5ff);">
          <p style="margin:0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#07070d;font-weight:700;">Neon Coast Studio</p>
          <h1 style="margin:8px 0 0;font-size:24px;line-height:1.25;color:#ffffff;">${escapeHtml(subject)}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#d4d4e0;">
            Your <strong style="color:#ffffff;">${escapeHtml(input.templateName)}</strong> generation has finished processing and is ready in your cloud gallery.
          </p>
          <p style="margin:0 0 22px;font-size:13px;line-height:1.5;color:#a1a1b5;">
            Finished exports are stored securely for 14 days. Download your files anytime from your dashboard.
          </p>
          <a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:12px 22px;border-radius:10px;background-color:#ff2e93;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">
            Open My Gallery
          </a>
          ${mediaLinkHtml}
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  const text = [
    subject,
    "",
    `Your ${input.templateName} generation has finished processing.`,
    `Open your gallery: ${dashboardUrl}`,
    input.primaryMediaUrl ? `Direct download: ${input.primaryMediaUrl}` : "",
    "",
    "Note: Finished exports remain in your cloud gallery for 14 days.",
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
