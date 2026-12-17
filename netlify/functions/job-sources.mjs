import { adminClient } from "../../lib/job-ingestion/sync.mjs";
import { isAdministrator, dashboard, manage } from "../../lib/job-ingestion/admin.mjs";

export default async function jobSources(request) {
  const reply = (body, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    if (!(await isAdministrator(request))) return reply({ error: "Admin access required." }, 403);
    const db = adminClient();
    if (request.method === "GET") return reply(await dashboard(db));
    if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
    const body = await request.json().catch(() => null);
    if (!body) return reply({ error: "Invalid request." }, 400);
    const error = await manage(db, body);
    return error ? reply({ error }, 400) : reply({ ok: true });
  } catch {
    return reply({ error: "Job sources unavailable. Check server configuration and migrations." }, 503);
  }
}
export const config = {
  path: "/api/job-sources",
  method: ["GET", "POST"],
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip"] },
};
