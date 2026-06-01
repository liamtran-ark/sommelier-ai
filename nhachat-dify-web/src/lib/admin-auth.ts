import { NextResponse } from "next/server";

// Returns a NextResponse to short-circuit the route when auth fails, or null
// when the request is authorized. Usage:
//   const denied = checkAdmin(req);
//   if (denied) return denied;
export function checkAdmin(req: Request): NextResponse | null {
  const token = process.env.ADMIN_TOKEN;
  if (!token) {
    return NextResponse.json(
      { error: "ADMIN_TOKEN is not configured on the server." },
      { status: 500 }
    );
  }
  const auth = req.headers.get("authorization") || "";
  if (auth !== `Bearer ${token}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
