import { isResponse, requireUser } from "@/lib/auth";
import { objectBody, positiveId } from "@/lib/api";
import { createSpace, deleteSpace, listSpaces, updateSpace } from "@/lib/db";

function values(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (!name || name.length > 60) return null;
  if (description.length > 240) return null;
  return { name, description: description || null };
}

export async function GET() {
  const user = await requireUser();
  if (isResponse(user)) return user;
  return Response.json(await listSpaces(user.role === "user" ? user.id : undefined), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const input = body && values(body);
  if (!input) return Response.json({ error: "Space name is required (up to 60 characters); description is limited to 240." }, { status: 400 });
  try { return Response.json(await createSpace(input.name, input.description, user.id), { status: 201 }); }
  catch { return Response.json({ error: "A space with that name already exists." }, { status: 409 }); }
}

export async function PATCH(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const id = positiveId(body?.id);
  const input = body && values(body);
  if (!id || !input) return Response.json({ error: "Valid space details are required." }, { status: 400 });
  try {
    const space = await updateSpace(id, input.name, input.description);
    return space ? Response.json(space) : Response.json({ error: "Space not found." }, { status: 404 });
  } catch { return Response.json({ error: "A space with that name already exists." }, { status: 409 }); }
}

export async function DELETE(request: Request) {
  const user = await requireUser("admin");
  if (isResponse(user)) return user;
  const body = await objectBody(request);
  const id = positiveId(body?.id);
  if (!id) return Response.json({ error: "A valid space ID is required." }, { status: 400 });
  const result = await deleteSpace(id);
  if (result === "in_use") return Response.json({ error: "Move or delete this space’s events first." }, { status: 409 });
  if (result === "not_found") return Response.json({ error: "Space not found." }, { status: 404 });
  return new Response(null, { status: 204 });
}
