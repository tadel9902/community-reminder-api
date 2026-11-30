import { createMiddleware } from "@tanstack/react-start";
import { searchLimitMessage } from "./search-limit";

export function searchAccess(weight: number, operation: string) {
  return createMiddleware({ type: "function" })
    .client(async ({ next }) => {
      const { enforceSearchCooldown, notifySearchLimit } = await import("./search-limit-client");
      const { supabase } = await import("./client");
      const { data } = await supabase.auth.getSession();
      const scope = data.session?.user.id ?? "guest";
      enforceSearchCooldown(scope);
      try {
        return await next();
      } catch (error) {
        throw notifySearchLimit(error, scope);
      }
    })
    .server(async ({ data: input, next }) => {
      const { getRequest, setResponseHeader, setResponseStatus } =
        await import("@tanstack/react-start/server");
      const { supabaseAdmin } = await import("./client.server");
      const { consumeSearchBudget } = await import("@/integrations/supabase/search-budget.server");
      const { normalizeSearchIp } = await import("./search-ip");
      const request = getRequest();
      const authHeader = request.headers.get("authorization");
      let userId: string | null = null;
      if (authHeader) {
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const { data, error } = await supabaseAdmin.auth.getUser(token);
        if (error || !data.user?.email_confirmed_at) {
          throw new Error("Vui lòng đăng nhập bằng tài khoản đã xác nhận email.");
        }
        userId = data.user.id;
      }
      // This project deploys on Cloudflare. Do not accept spoofable X-Forwarded-For,
      // cookies or client-provided guest/device IDs as quota identities.
      const ip = normalizeSearchIp(request.headers.get("cf-connecting-ip"));
      setResponseHeader("Cache-Control", "private, no-store");
      const { summarizeSearchInput } = await import("./search-ip");
      const budget = await consumeSearchBudget(ip, userId, weight, {
        ip,
        operation,
        query: summarizeSearchInput(input),
        requestId: (request.headers.get("cf-ray") ?? "").slice(0, 64),
        userAgent: (request.headers.get("user-agent") ?? "").slice(0, 256),
      });
      if (!budget.allowed) {
        setResponseStatus(429);
        setResponseHeader("Retry-After", String(budget.retryAfter));
        throw new Error(
          searchLimitMessage({
            blocked: budget.blocked,
            retryAt: Date.now() + budget.retryAfter * 1000,
          }),
        );
      }
      return next({ context: { searchUserId: userId } });
    });
}
