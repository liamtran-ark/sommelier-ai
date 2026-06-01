import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { checkAdmin } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Next 16: dynamic route params are async.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = checkAdmin(req);
  if (denied) return denied;

  if (!sql) {
    return NextResponse.json({ error: "DATABASE_URL not configured on the server." }, { status: 500 });
  }

  try {
    const { id } = await params;
    const rows = await sql`
      SELECT id, msg_num, role, content, metadata, created_at, device_id
      FROM messages
      WHERE conversation_id = ${id}
      ORDER BY msg_num ASC
    `;

    return NextResponse.json(
      { conversation_id: id, messages: rows },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown database error";
    console.error("[admin/conversations/[id]] query failed:", err);
    return NextResponse.json(
      { error: `Database query failed: ${message}` },
      { status: 500 }
    );
  }
}
