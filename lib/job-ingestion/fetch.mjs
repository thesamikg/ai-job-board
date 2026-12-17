const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function readJsonWithLimit(response, maxBytes) {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error(`Response exceeds ${maxBytes} bytes.`);
  }

  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`Response exceeds ${maxBytes} bytes.`);
    }
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel("response too large");
      throw new Error(`Response exceeds ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }

  const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
  return JSON.parse(body);
}

export async function fetchJson(url, options = {}) {
  const { timeoutMs = 12000, retries = 1, maxBytes = 10 * 1024 * 1024 } = options;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await wait(350);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        redirect: "error",
        headers: {
          Accept: "application/json",
          "User-Agent": "AIRoboticsJob-Sync/1.0",
        },
        signal: controller.signal,
      });

      if (response.status !== 200 || response.headers.has("content-range")) {
        const error = new Error(`Source returned HTTP ${response.status}.`);
        error.status = response.status;
        const retry = response.headers.get("retry-after");
        if (retry) error.delay = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
        await response.body?.cancel();
        throw error;
      }

      return await readJsonWithLimit(response, maxBytes);
    } catch (error) {
      lastError =
        error?.name === "AbortError" ? new Error(`Source request timed out after ${timeoutMs}ms.`) : error;
      const retryable =
        error instanceof TypeError ||
        error?.name === "AbortError" ||
        RETRYABLE_STATUS_CODES.has(error?.status);
      if (!retryable || attempt === retries) break;
      if (error.delay > 5000) break;
      await wait(Math.max(error.delay || 0, 1000 * 2 ** attempt));
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError || new Error("Source request failed.");
}
