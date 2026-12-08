import { isResponse, requireUser } from "@/lib/auth";
import { objectBody, positiveId } from "@/lib/api";
import { listNotifications, markNotificationsRead } from "@/lib/db";

export async function GET() {
  const user = await requireUser("user");
  if (isResponse(user)) return user;
  return Response.json(await listNotifications(user.id), { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const user = await requireUser("user");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  let id: number | undefined;
  if (body?.id !== undefined) {
    const parsedId = positiveId(body.id);
    if (!parsedId) return Response.json({ error: "Invalid notification ID." }, { status: 400 });
    id = parsedId;
  }
  if (!await markNotificationsRead(user.id, id)) return Response.json({ error: "Notification not found." }, { status: 404 });
  return Response.json(await listNotifications(user.id));
}
