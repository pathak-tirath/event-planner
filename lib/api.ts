export async function objectBody(request: Request) {
  try {
    const input: unknown = await request.json();
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    return input as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function positiveId(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}
