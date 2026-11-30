/** Bound dependency requests, while preserving cancellation from the caller. */
export function createBoundedFetch(fetcher: typeof fetch, timeoutMs = 12_000): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const abort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) abort();
    else callerSignal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      () =>
        controller.abort(new DOMException("Kết nối quá chậm. Vui lòng thử lại.", "TimeoutError")),
      timeoutMs,
    );
    try {
      const response = await fetcher(input, { ...init, signal: controller.signal });
      // Supabase consumes the body after fetch resolves; include it in the deadline.
      const body = await response.arrayBuffer();
      return new Response(body.byteLength ? body : null, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", abort);
    }
  };
}
