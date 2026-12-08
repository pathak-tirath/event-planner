import { connection } from "next/server";
import { isResponse, requireUser } from "@/lib/auth";
import { objectBody, positiveId } from "@/lib/api";
import { deleteEvent, insertEvent, listAttendees, listEvents, notifyUsers, updateEvent, type EventInput } from "@/lib/db";

function validateEvent(body: Record<string, unknown>): EventInput | Response {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const location = typeof body.location === "string" ? body.location.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const startsAt = typeof body.startsAt === "string" ? new Date(body.startsAt) : null;
  const spaceId = positiveId(body.spaceId);
  if (!title || title.length > 120) return Response.json({ error: "Event name is required (up to 120 characters)." }, { status: 400 });
  if (!location || location.length > 160) return Response.json({ error: "Location is required (up to 160 characters)." }, { status: 400 });
  if (description.length > 500) return Response.json({ error: "Details must be 500 characters or fewer." }, { status: 400 });
  if (!startsAt || Number.isNaN(startsAt.getTime())) return Response.json({ error: "Please choose a valid date and time." }, { status: 400 });
  if (startsAt.getTime() <= Date.now()) return Response.json({ error: "Event date and time must be in the future." }, { status: 400 });
  if (!spaceId) return Response.json({ error: "Please choose a valid space." }, { status: 400 });
  return { title, description: description || null, location, startsAt: startsAt.toISOString(), spaceId };
}

export async function GET(request: Request) {
  await connection();
  const user = await requireUser();
  if (isResponse(user)) return user;
  const view = new URL(request.url).searchParams.get("view");
  const visibleEvents = (await listEvents(user.id)).filter((event) => {
    if (user.role === "admin") return true;
    if (view === "history") return event.myStatus !== null;
    return event.joinedSpace && event.myStatus === null;
  });
  const events = await Promise.all(visibleEvents.map(async (event) => ({
    ...event,
    attendees: user.role === "admin" ? await listAttendees(event.id) : undefined,
  })));
  return Response.json(events, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  if (!body) return Response.json({ error: "Please submit valid event details." }, { status: 400 });
  const input = validateEvent(body);
  if (input instanceof Response) return input;
  try {
    const event = await insertEvent(input, user.id);
    await notifyUsers(event);
    return Response.json({ ...event, attendees: await listAttendees(event.id) }, { status: 201 });
  } catch (error) {
    console.error("Failed to create event", error);
    return Response.json({ error: "Could not create the event. Check the selected space." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  if (!body) return Response.json({ error: "Please submit valid event details." }, { status: 400 });
  const id = positiveId(body.id);
  if (!id) return Response.json({ error: "A valid event ID is required." }, { status: 400 });
  const input = validateEvent(body);
  if (input instanceof Response) return input;
  try {
    const event = await updateEvent(id, input, user.id);
    if (!event) return Response.json({ error: "Event not found." }, { status: 404 });
    return Response.json({ ...event, attendees: await listAttendees(event.id) });
  } catch (error) {
    console.error("Failed to update event", error);
    return Response.json({ error: "Could not update the event. Check the selected space." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const id = positiveId(body?.id);
  if (!id) return Response.json({ error: "A valid event ID is required." }, { status: 400 });
  if (!await deleteEvent(id)) return Response.json({ error: "Event not found." }, { status: 404 });
  return new Response(null, { status: 204 });
}
