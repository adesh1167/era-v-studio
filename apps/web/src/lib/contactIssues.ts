export type SupportTicketStatus = "open" | "in_progress" | "resolved";

export type SupportMessageSender = "user" | "admin";

export interface SupportTicketMessage {
  id: string;
  sender: SupportMessageSender;
  senderName: string;
  senderEmail: string | null;
  body: string;
  createdAt: string;
  emailMessageId?: string | null;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  issueId: string;
  issueLabel: string;
  message: string;
  status: SupportTicketStatus;
  emailSent: boolean;
  emailTransport: string | null;
  adminReply: string | null;
  repliedByEmail: string | null;
  repliedAt: string | null;
  messages: SupportTicketMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface ContactIssueOption {
  id: string;
  label: string;
  description: string;
}

export const CONTACT_ISSUES: readonly ContactIssueOption[] = [
  {
    id: "credits_billing",
    label: "Credits & Payment Issue",
    description: "Missing credits after checkout, payment verification, or receipt help.",
  },
  {
    id: "generation_failed",
    label: "Generation Failed or Stuck",
    description: "A selfie or video mission failed, timed out, or did not refund credits.",
  },
  {
    id: "photo_video_quality",
    label: "Photo or Video Quality Issue",
    description: "Likeness mismatch, framing issue, or unexpected output artifacts.",
  },
  {
    id: "download_vault",
    label: "Download or Media Vault Issue",
    description: "Unable to view, play, or download finished exports from Media Vault.",
  },
  {
    id: "account_signin",
    label: "Account & Sign-In Help",
    description: "Trouble accessing your account or updating account details.",
  },
  {
    id: "refund_request",
    label: "Refund Request",
    description: "Request a credit or payment review under our Refund Policy.",
  },
  {
    id: "bug_report",
    label: "Report a Bug",
    description: "Something on the site is broken or behaving unexpectedly.",
  },
  {
    id: "other",
    label: "General Question / Other",
    description: "Partnerships, feedback, or anything else we can help with.",
  },
] as const;

export function findContactIssue(id: string): ContactIssueOption | undefined {
  return CONTACT_ISSUES.find((item) => item.id === id);
}

export function normalizeTicketStatus(value: unknown): SupportTicketStatus {
  if (value === "in_progress" || value === "resolved") {
    return value;
  }
  return "open";
}

/**
 * Normalizes a Firestore ticket's `messages` array, falling back cleanly
 * to legacy `message` + `adminReply` fields for tickets created before threading.
 */
export function normalizeTicketMessages(
  data: Record<string, unknown>,
  fallbackCreatedAt: string,
  fallbackRepliedAt: string | null
): SupportTicketMessage[] {
  const rawList = Array.isArray(data.messages) ? data.messages : null;
  if (rawList && rawList.length > 0) {
    const parsed: SupportTicketMessage[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i] as Record<string, unknown> | null;
      if (!item || typeof item.body !== "string" || !item.body.trim()) continue;
      parsed.push({
        id: typeof item.id === "string" && item.id ? item.id : `msg_${i}`,
        sender: item.sender === "admin" ? "admin" : "user",
        senderName:
          typeof item.senderName === "string" && item.senderName.trim()
            ? item.senderName.trim()
            : item.sender === "admin"
              ? "Era V Support"
              : String(data.userName ?? "Member"),
        senderEmail:
          typeof item.senderEmail === "string" ? item.senderEmail : null,
        body: item.body,
        createdAt:
          typeof item.createdAt === "string" && item.createdAt
            ? item.createdAt
            : fallbackCreatedAt,
        emailMessageId:
          typeof item.emailMessageId === "string" ? item.emailMessageId : null,
      });
    }
    if (parsed.length > 0) {
      return parsed;
    }
  }

  // Backward-compatible fallback for legacy tickets
  const legacy: SupportTicketMessage[] = [];
  const initialBody = typeof data.message === "string" ? data.message.trim() : "";
  if (initialBody) {
    legacy.push({
      id: "initial",
      sender: "user",
      senderName: String(data.userName ?? "Member"),
      senderEmail: typeof data.userEmail === "string" ? data.userEmail : null,
      body: initialBody,
      createdAt: fallbackCreatedAt,
      emailMessageId: null,
    });
  }

  const legacyReply =
    typeof data.adminReply === "string" ? data.adminReply.trim() : "";
  if (legacyReply) {
    legacy.push({
      id: "legacy_admin_reply",
      sender: "admin",
      senderName: "Era V Support",
      senderEmail:
        typeof data.repliedByEmail === "string" ? data.repliedByEmail : null,
      body: legacyReply,
      createdAt: fallbackRepliedAt || fallbackCreatedAt,
      emailMessageId: null,
    });
  }

  return legacy;
}
