export async function api(path: string, body?: unknown) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) {
    const detail = await r.text();
    const message =
      r.status === 403
        ? "La sesión actual no tiene permisos de administración."
        : r.status === 401 && path !== "auth"
          ? "La sesión ha caducado."
          : detail;
    throw Object.assign(new Error(message), { status: r.status });
  }
  return r.headers.get("content-type")?.includes("application/json")
    ? r.json()
    : null;
}

export function deadline(value: string) {
  return new Date(value).toLocaleString("es-ES", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Madrid",
  });
}
