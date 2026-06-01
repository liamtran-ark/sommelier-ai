import { sql } from "./db";

export type MessageRole = "user" | "assistant" | "elicitation" | "product_card";

export type LogMessageInput = {
  conversationId: string;
  deviceId: string | null;
  role: MessageRole;
  content: string | null;
  metadata?: Record<string, unknown> | null;
};

// Atomic-ish msg_num assignment: subquery picks MAX+1 inside the INSERT.
// On UNIQUE violation (23505) we retry once — the subquery will have advanced.
// In practice races are scoped to one conversation_id (one browser tab),
// so conflicts are rare.
async function insertOnce(input: LogMessageInput) {
  if (!sql) return;
  const metaJson = input.metadata ? JSON.stringify(input.metadata) : null;
  await sql`
    INSERT INTO messages (conversation_id, device_id, msg_num, role, content, metadata)
    VALUES (
      ${input.conversationId},
      ${input.deviceId},
      COALESCE(
        (SELECT MAX(msg_num) + 1 FROM messages WHERE conversation_id = ${input.conversationId}),
        1
      ),
      ${input.role},
      ${input.content},
      ${metaJson}::jsonb
    )
  `;
}

export async function logMessageAwaitable(input: LogMessageInput): Promise<void> {
  try {
    await insertOnce(input);
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "23505") {
      try {
        await insertOnce(input);
        return;
      } catch (retryErr) {
        console.error("[log_message] retry after 23505 failed:", retryErr);
        return;
      }
    }
    console.error("[log_message] insert failed:", err);
  }
}

export function logMessage(input: LogMessageInput): void {
  // Fire-and-forget — matches the style of log-question.ts
  void logMessageAwaitable(input);
}
