import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { checkAdmin } from "@/lib/admin-auth";

// Force fully dynamic execution — this endpoint must read the Authorization
// header on every request and query live DB state. Never cache.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const denied = checkAdmin(req);
  if (denied) return denied;

  if (!sql) {
    return NextResponse.json({ error: "DATABASE_URL not configured on the server." }, { status: 500 });
  }

  try {
    const rows = await sql`
      SELECT
        m.conversation_id,
        MIN(m.created_at)  AS started_at,
        MAX(m.created_at)  AS last_msg_at,
        COUNT(*)::int      AS msg_count,
        MAX(m.device_id)   AS device_id,
        (
          SELECT m2.content
          FROM messages m2
          WHERE m2.conversation_id = m.conversation_id AND m2.role = 'user'
          ORDER BY m2.msg_num ASC
          LIMIT 1
        ) AS first_user_msg
      FROM messages m
      GROUP BY m.conversation_id
      ORDER BY last_msg_at DESC
      LIMIT 250
    `;

    return NextResponse.json(
      { conversations: rows },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown database error";
    console.error("[admin/conversations] query failed:", err);
    return NextResponse.json(
      { error: `Database query failed: ${message}` },
      { status: 500 }
    );
  }
}
