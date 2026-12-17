import jobsHandler from "../../api/jobs.js";

export default async function submitJob(request) {
  let statusCode = 200;
  const headers = {};
  let responseBody = "";
  const apiRequest = {
    method: request.method,
    body: await request.text(),
    headers: {
      authorization: request.headers.get("authorization") || "",
    },
  };
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    setHeader(name, value) {
      headers[name] = value;
      return this;
    },
    end(body = "") {
      responseBody = String(body);
      return this;
    },
  };

  await jobsHandler(apiRequest, response);
  return new Response(responseBody, { status: statusCode, headers });
}

export const config = {
  path: "/api/jobs",
  method: "POST",
  rateLimit: {
    windowLimit: 5,
    windowSize: 60,
    aggregateBy: ["ip"],
  },
};
