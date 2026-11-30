import { createFileRoute } from "@tanstack/react-router";
import { verifyClanBotSchema, verifyClanBotFn } from "@/lib/clan-bot";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
export const Route = createFileRoute("/api/xxxibgdrgn/verify")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { headers }),
      POST: async ({ request }) => {
        const reader = request.body?.getReader();
        if (!reader)
          return new Response(JSON.stringify({ valid: false }), { status: 400, headers });
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > 2048) {
              await reader.cancel();
              return new Response(null, { status: 413, headers });
            }
            chunks.push(value);
          }
          const bytes = new Uint8Array(length);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.length;
          }
          let raw: unknown;
          try {
            raw = JSON.parse(new TextDecoder().decode(bytes));
          } catch {
            return new Response(JSON.stringify({ valid: false }), { status: 400, headers });
          }
          const parsed = verifyClanBotSchema.safeParse(raw);
          if (!parsed.success)
            return new Response(JSON.stringify({ valid: false }), { status: 400, headers });
          const result = await verifyClanBotFn({ data: parsed.data });
          const status =
            !result.valid && result.code === "SERVICE_UNAVAILABLE"
              ? 503
              : !result.valid && result.code === "RATE_LIMITED"
                ? 429
                : 200;
          return new Response(JSON.stringify(result), { status, headers });
        } catch {
          return new Response(JSON.stringify({ valid: false, code: "SERVICE_UNAVAILABLE" }), {
            status: 503,
            headers,
          });
        }
      },
    },
  },
});
