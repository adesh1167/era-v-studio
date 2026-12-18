export const EMAIL_BRAND_NAME = "Era V Studio";
export const EMAIL_BRAND_SLOGAN = "One Last Selfie Before The Next Era";
export const EMAIL_DEFAULT_SUPPORT_EMAIL = "support@eravstudio.com";

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailButtonOptions {
  href: string;
  label: string;
  uppercase?: boolean;
}

export function renderEmailButton(options: EmailButtonOptions): string {
  const textTransform = options.uppercase
    ? "text-transform:uppercase;letter-spacing:0.5px;"
    : "";
  return `<a href="${escapeEmailHtml(options.href)}" class="email-btn email-white" style="display:inline-block;padding:12px 22px;border-radius:10px;background-color:#f43f5e;background-image:linear-gradient(90deg,#f59e0b,#f43f5e);color:#ffffff;-webkit-text-fill-color:#ffffff;font-weight:700;font-size:13px;line-height:1.2;text-decoration:none;${textTransform}"><span class="email-white" style="color:#ffffff;-webkit-text-fill-color:#ffffff;">${escapeEmailHtml(options.label)}</span></a>`;
}

export interface EmailLayoutOptions {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  supportEmail?: string;
  unsubscribeUrl?: string;
  maxWidth?: number;
}

export function buildUnsubscribeHref(supportEmail?: string): string {
  const email = (supportEmail || EMAIL_DEFAULT_SUPPORT_EMAIL).trim();
  return `mailto:${email}?subject=Unsubscribe`;
}

export function buildEmailFooterText(options?: {
  supportEmail?: string;
  unsubscribeUrl?: string;
}): string {
  const unsubscribeTarget =
    options?.unsubscribeUrl || buildUnsubscribeHref(options?.supportEmail);
  return [
    "---",
    `${EMAIL_BRAND_NAME} — ${EMAIL_BRAND_SLOGAN}`,
    `Unsubscribe: ${unsubscribeTarget}`,
  ].join("\n");
}

export function renderEmailLayout(options: EmailLayoutOptions): string {
  const maxWidth = options.maxWidth ?? 600;
  const unsubscribeHref =
    options.unsubscribeUrl || buildUnsubscribeHref(options.supportEmail);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <meta name="supported-color-schemes" content="light dark" />
    <style>
      :root {
        color-scheme: light dark;
        supported-color-schemes: light dark;
      }
      .email-white,
      .email-white span,
      .email-white a,
      .email-btn,
      .email-btn span {
        color: #ffffff !important;
        -webkit-text-fill-color: #ffffff !important;
      }
      @media (prefers-color-scheme: dark) {
        body,
        .email-body {
          background-color: #09090b !important;
          color: #f4f4f6 !important;
        }
        .email-card {
          background-color: #121217 !important;
          border-color: #27272a !important;
        }
        .email-text {
          color: #f4f4f6 !important;
        }
        .email-text-strong {
          color: #ffffff !important;
        }
        .email-text-secondary {
          color: #d4d4d8 !important;
        }
        .email-text-muted {
          color: #a1a1aa !important;
        }
        .email-panel {
          background-color: #0d0d11 !important;
          border-color: #27272a !important;
        }
        .email-accent,
        .email-link {
          color: #fbbf24 !important;
        }
        .email-footer {
          border-top-color: #27272a !important;
        }
        .email-footer-text,
        .email-footer-link {
          color: #71717a !important;
        }
        .email-white,
        .email-white span,
        .email-white a,
        .email-btn,
        .email-btn span {
          color: #ffffff !important;
          -webkit-text-fill-color: #ffffff !important;
        }
      }
      [data-ogsc] body,
      [data-ogsc] .email-body {
        background-color: #09090b !important;
        color: #f4f4f6 !important;
      }
      [data-ogsc] .email-card {
        background-color: #121217 !important;
        border-color: #27272a !important;
      }
      [data-ogsc] .email-text {
        color: #f4f4f6 !important;
      }
      [data-ogsc] .email-text-strong {
        color: #ffffff !important;
      }
      [data-ogsc] .email-text-secondary {
        color: #d4d4d8 !important;
      }
      [data-ogsc] .email-text-muted {
        color: #a1a1aa !important;
      }
      [data-ogsc] .email-panel {
        background-color: #0d0d11 !important;
        border-color: #27272a !important;
      }
      [data-ogsc] .email-accent,
      [data-ogsc] .email-link {
        color: #fbbf24 !important;
      }
      [data-ogsc] .email-footer {
        border-top-color: #27272a !important;
      }
      [data-ogsc] .email-footer-text,
      [data-ogsc] .email-footer-link {
        color: #71717a !important;
      }
      [data-ogsc] .email-white,
      [data-ogsc] .email-white span,
      [data-ogsc] .email-white a,
      [data-ogsc] .email-btn,
      [data-ogsc] .email-btn span {
        color: #ffffff !important;
        -webkit-text-fill-color: #ffffff !important;
      }
    </style>
  </head>
  <body class="email-body" style="margin:0;padding:24px;background-color:#f4f4f5;color:#18181b;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-card" style="max-width:${maxWidth}px;margin:0 auto;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;">
      <tr>
        <td class="email-header" style="padding:24px 28px;background-color:#f59e0b;background-image:linear-gradient(90deg,#f59e0b,#f43f5e);">
          <p class="email-white" style="margin:0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#ffffff;-webkit-text-fill-color:#ffffff;font-weight:700;">
            <span class="email-white" style="color:#ffffff;-webkit-text-fill-color:#ffffff;">${escapeEmailHtml(options.eyebrow)}</span>
          </p>
          <h1 class="email-white" style="margin:8px 0 0;font-size:21px;line-height:1.25;color:#ffffff;-webkit-text-fill-color:#ffffff;">
            <span class="email-white" style="color:#ffffff;-webkit-text-fill-color:#ffffff;">${escapeEmailHtml(options.heading)}</span>
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          ${options.bodyHtml}
        </td>
      </tr>
    </table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:${maxWidth}px;margin:16px auto 0;">
      <tr>
        <td class="email-footer" style="padding:14px 24px 4px;border-top:1px solid #e4e4e7;text-align:center;">
          <p class="email-footer-text" style="margin:0;font-size:11px;line-height:1.6;color:#9ca3af;">
            <strong class="email-footer-text" style="color:#9ca3af;font-weight:600;">${escapeEmailHtml(EMAIL_BRAND_NAME)}</strong> &middot; ${escapeEmailHtml(EMAIL_BRAND_SLOGAN)}
          </p>
          <p class="email-footer-text" style="margin:4px 0 0;font-size:11px;line-height:1.6;color:#9ca3af;">
            <a href="${escapeEmailHtml(unsubscribeHref)}" class="email-footer-link" style="color:#9ca3af;text-decoration:underline;">Unsubscribe</a>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
}
