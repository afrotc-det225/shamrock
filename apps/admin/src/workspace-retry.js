export async function retryWorkspaceRequest(request, signal) {
  for (const delay of [300, 1000]) {
    try {
      return await request();
    } catch (error) {
      if (signal?.aborted || error.retryAfterSeconds || error.code === "SERVICE_LIMIT_REACHED" ||
          !(error instanceof TypeError || [500, 502, 503, 504].includes(error.status) ||
            ["VIEW_AS_CHANGED", "SNAPSHOT_CHANGED"].includes(error.code))) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
      signal?.throwIfAborted();
    }
  }
  return request();
}
