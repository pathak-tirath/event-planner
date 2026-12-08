import { isResponse, requireUser } from "@/lib/auth";
import { objectBody, positiveId } from "@/lib/api";
import { setRsvp, type RsvpStatus } from "@/lib/db";

export async function POST(request: Request) {
  const user = await requireUser("user");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const eventId = positiveId(body?.eventId);
  const status = body?.status === "accepted" || body?.status === "declined" ? body.status as RsvpStatus : null;
  if (!eventId || !status) return Response.json({ error: "A valid event and response are required." }, { status: 400 });
  if (!await setRsvp(eventId, user.id, status)) return Response.json({ error: "Event not found." }, { status: 404 });
  return Response.json({ eventId, status });
}
