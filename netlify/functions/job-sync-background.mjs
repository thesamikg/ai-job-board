import { hasValidBearerToken, requireSyncToken } from "../../lib/job-ingestion/auth.mjs";
import { runJobSync } from "../../lib/job-ingestion/sync.mjs";

export default async function jobSyncBackground(request) {
  let expectedToken;
  try {
    expectedToken = requireSyncToken();
  } catch (error) {
    console.error(`[job-sync] ${error.message}`);
    return new Response("Job sync is not configured.", { status: 503 });
  }

  if (!hasValidBearerToken(request, expectedToken)) {
    console.warn("[job-sync] rejected unauthorized background invocation");
    return new Response("Unauthorized", { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body || !(body.key === null || (typeof body.key === "string" && /^[a-z0-9-]+$/.test(body.key))))
    return new Response(null, { status: 400 });
  let result;
  try {
    result = await runJobSync({ sourceKeys: body.key ? [body.key] : [] });
  } catch (error) {
    console.error(
      error.message.startsWith("A job sync")
        ? "Sync already running"
        : "Cannot start sync. Check source and database configuration.",
    );
    return;
  }
  console.log(
    `[job-sync] completed: ${JSON.stringify({
      succeededSources: result.succeededSources,
      failedSources: result.failedSources,
      results: result.results,
    })}`,
  );
}

export const config = {
  background: true,
  method: "POST",
  path: "/internal/job-sync-background",
  rateLimit: {
    windowLimit: 10,
    windowSize: 60,
    aggregateBy: ["ip"],
  },
};
