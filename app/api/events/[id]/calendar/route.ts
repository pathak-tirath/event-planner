import { isResponse, requireUser } from "@/lib/auth";
import { getEvent } from "@/lib/db";

const escapeIcs = (value: string) => value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
const icsDate = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

export async function GET(_request: Request, context: RouteContext<"/api/events/[id]/calendar">) {
  const user = await requireUser();
  if (isResponse(user)) return user;
  const { id: value } = await context.params;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Invalid event ID." }, { status: 400 });
  const event = await getEvent(id, user.id);
  if (!event) return Response.json({ error: "Event not found." }, { status: 404 });

  const start = new Date(event.startsAt);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const calendar = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Gather//Event Planner//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:gather-event-${event.id}@local`, `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`, `SUMMARY:${escapeIcs(event.title)}`,
    `LOCATION:${escapeIcs(event.location)}`, `DESCRIPTION:${escapeIcs(event.description ?? "")}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  return new Response(calendar, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="gather-event-${event.id}.ics"`,
    },
  });
}
