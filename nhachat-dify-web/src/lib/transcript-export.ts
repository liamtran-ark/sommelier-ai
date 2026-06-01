// Serialize an admin transcript to a markdown string suitable for pasting
// into Slack, email, or a ticket. Keeps the admin page free of string-concat
// noise. Pure — no DOM, no clipboard calls.

import { formatAbsolute } from "./format-time";

export type ExportRole = "user" | "assistant" | "elicitation" | "product_card";

export interface ExportMessage {
  msg_num: number;
  role: ExportRole;
  content: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface ExportMeta {
  conversationId: string;
  deviceId: string | null;
}

interface ElicitationOption { label: string; value: string }
interface ElicitationPayload { question?: string; question_type?: string; options?: ElicitationOption[] }
interface WineCardPayload { name?: string; price?: string; link?: string; origin?: string }

function exportElicitation(meta: Record<string, unknown> | null): string {
  const payload = (meta?.payload as ElicitationPayload | undefined) ?? {};
  const lines: string[] = [];
  const qType = payload.question_type ? ` (${payload.question_type})` : "";
  lines.push(`**[Elicitation${qType}]** ${payload.question ?? "—"}`);
  if (Array.isArray(payload.options) && payload.options.length > 0) {
    for (const opt of payload.options) {
      lines.push(`  - ${opt.label}${opt.value && opt.value !== opt.label ? ` (${opt.value})` : ""}`);
    }
  }
  return lines.join("\n");
}

function exportProductCard(meta: Record<string, unknown> | null): string {
  const card = (meta?.card as WineCardPayload | undefined) ?? {};
  const bits = [card.name, card.price, card.origin].filter(Boolean).join(" · ");
  const link = card.link ? ` — ${card.link}` : "";
  return `**[Product card]** ${bits || "(no details)"}${link}`;
}

export function conversationToMarkdown(messages: ExportMessage[], meta: ExportMeta): string {
  const out: string[] = [];
  out.push(`# Conversation ${meta.conversationId}`);
  if (meta.deviceId) out.push(`Device: \`${meta.deviceId}\``);
  if (messages.length > 0) {
    out.push(`Spans ${formatAbsolute(messages[0].created_at)} → ${formatAbsolute(messages[messages.length - 1].created_at)}`);
  }
  out.push("");

  for (const m of messages) {
    const ts = formatAbsolute(m.created_at);
    const header = `**${m.role.toUpperCase()}** — ${ts} (#${m.msg_num})`;
    out.push(header);
    if (m.role === "user" || m.role === "assistant") {
      out.push((m.content || "").trim() || "_(empty)_");
    } else if (m.role === "elicitation") {
      out.push(exportElicitation(m.metadata));
    } else if (m.role === "product_card") {
      out.push(exportProductCard(m.metadata));
    }
    out.push("");
  }

  return out.join("\n").trim() + "\n";
}
