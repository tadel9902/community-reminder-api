import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * FUNCTION ANALYSIS
 * Location: src/lib/account/account.auth.functions.ts
 * Responsibility: Xử lý các nghiệp vụ phụ trợ đăng nhập và đăng ký (chuyển đổi identifier thành email, kiểm tra trùng lặp).
 * Reusability: Có, dùng cho AuthLoginForm và AuthRegisterForm.
 * Performance: Truy vấn nhanh trên index profiles (username/email).
 */

/**
 * Resolve usernames only on the server and return tokens after password verification.
 */
export const loginWithIdentifier = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        identifier: z.string().trim().min(1).max(254),
        password: z.string().min(1).max(1024),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createClient } = await import("@supabase/supabase-js");
    const { createBoundedFetch } = await import("@/integrations/supabase/bounded-fetch");
    let email = data.identifier.toLowerCase();
    let identifierResolved = true;
    if (!email.includes("@")) {
      const { data: row, error } = await supabaseAdmin
        .from("profiles")
        .select("email")
        .ilike("username", email.replace(/[%_\\]/g, "\\$&"))
        .maybeSingle();
      if (error) throw new Error("Không thể kết nối dịch vụ đăng nhập. Vui lòng thử lại.");
      identifierResolved = Boolean(row?.email);
      email = row?.email ?? "invalid-account@example.invalid";
    }
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("Authentication unavailable");
    const authClient = createClient(url, key, {
      global: { fetch: createBoundedFetch(fetch) },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: result, error } = await authClient.auth.signInWithPassword({
      email,
      password: data.password,
    });
    if (error && error.status !== 400 && error.code !== "invalid_credentials") {
      throw new Error("Dịch vụ đăng nhập đang chậm hoặc không khả dụng. Vui lòng thử lại.");
    }
    if (error || !result.session || !identifierResolved) {
      throw new Error("Sai tài khoản hoặc mật khẩu.");
    }
    return {
      access_token: result.session.access_token,
      refresh_token: result.session.refresh_token,
    };
  });

/** Kiểm tra username đã có người dùng chưa (đăng ký). */
export const isUsernameTaken = createServerFn({ method: "POST" })
  .validator((data) => z.object({ username: z.string().trim().min(5).max(254) }).parse(data))
  .handler(async ({ data }): Promise<{ taken: boolean }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("username", data.username.replace(/[%_\\]/g, "\\$&"))
      .maybeSingle();
    return { taken: Boolean(row) };
  });
