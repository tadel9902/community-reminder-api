import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { verifyHesaiLicenseSchema as requestSchema, verifyHesaiLicenseFn } from "@/lib/hesai";

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
export const Route = createFileRoute("/api/hesai/verify")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { headers }),
      POST: async ({ request }: { request: Request }) => {
        const raw = await request.text();
        if (raw.length > 2048) return new Response(null, { status: 413, headers });
        let input: z.infer<typeof requestSchema>;
        try {
          input = requestSchema.parse(JSON.parse(raw));
        } catch {
          return new Response(JSON.stringify({ valid: false }), { status: 400, headers });
        }
        try {
          const result = await verifyHesaiLicenseFn({ data: input });
          return new Response(JSON.stringify(result), { headers });
        } catch (e: unknown) {
          return new Response(
            JSON.stringify({
              error: "License service unavailable",
              details: e instanceof Error ? e.message : String(e),
            }),
            {
              status: 503,
              headers,
            },
          );
        }
      },
      GET: async () =>
        new Response(JSON.stringify({ valid: false, reason: "Update extension" }), {
          status: 426,
          headers,
        }),
    },
  },
});
