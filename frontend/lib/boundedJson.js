export class JsonBodyError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function readBoundedJson(message, maxBytes) {
  const declaredSize = Number(message.headers.get("content-length"));
  if (declaredSize > maxBytes) {
    throw new JsonBodyError("Request body is too large.", 413);
  }
  const reader = message.body?.getReader();
  if (!reader) throw new JsonBodyError("A JSON body is required.", 400);

  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new JsonBodyError("Request body is too large.", 413);
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch (error) {
    if (error instanceof JsonBodyError) throw error;
    throw new JsonBodyError("Invalid JSON body.", 400);
  } finally {
    reader.releaseLock();
  }
}
