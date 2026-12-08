import { isResponse, requireUser } from "@/lib/auth";
import { objectBody, positiveId } from "@/lib/api";
import { joinSpace, leaveSpace } from "@/lib/db";

export async function POST(request: Request) {
  const user = await requireUser("user");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const spaceId = positiveId(body?.spaceId);
  if (!spaceId) return Response.json({ error: "A valid space is required." }, { status: 400 });
  if (!await joinSpace(spaceId, user.id)) return Response.json({ error: "Space not found." }, { status: 404 });
  return Response.json({ spaceId, joined: true });
}

export async function DELETE(request: Request) {
  const user = await requireUser("user");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const spaceId = positiveId(body?.spaceId);
  if (!spaceId) return Response.json({ error: "A valid space is required." }, { status: 400 });
  await leaveSpace(spaceId, user.id);
  return new Response(null, { status: 204 });
}
