import { cookies } from "next/headers";
import { userForSession, type AppUser, type Role } from "@/lib/db";

export const SESSION_COOKIE = "gather_session";

export async function currentUser(): Promise<AppUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return userForSession(token);
}

export async function requireUser(role?: Role): Promise<AppUser | Response> {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  if (role && user.role !== role) return Response.json({ error: "You do not have permission to do that." }, { status: 403 });
  return user;
}

export function isResponse(value: AppUser | Response): value is Response {
  return value instanceof Response;
}
