import { hasValidBearerToken, requireSyncToken } from "../../lib/job-ingestion/auth.mjs";
import { enqueue } from "../../lib/job-ingestion/admin.mjs";
export default async function schedule(request) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  try {
    if (!hasValidBearerToken(request, requireSyncToken())) return new Response(null, { status: 401 });
    await enqueue();
    return new Response(null, { status: 202 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
export const config = { path: "/internal/sync-jobs", method: "POST" };
