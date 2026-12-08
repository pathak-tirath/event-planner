import { cookies } from "next/headers";
import { authenticateUser, createSession, removeSession } from "@/lib/db";
import { currentUser, SESSION_COOKIE } from "@/lib/auth";
import { objectBody } from "@/lib/api";

export async function GET() {
  return Response.json({ user: await currentUser() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const body = await objectBody(request);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) return Response.json({ error: "Email and password are required." }, { status: 400 });

  const user = await authenticateUser(email, password);
  if (!user) return Response.json({ error: "Incorrect email or password." }, { status: 401 });
  const session = await createSession(user.id);
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(session.expiresAt),
  });
  return Response.json({ user });
}

export async function DELETE() {
  const store = await cookies();
  await removeSession(store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
  return new Response(null, { status: 204 });
}
