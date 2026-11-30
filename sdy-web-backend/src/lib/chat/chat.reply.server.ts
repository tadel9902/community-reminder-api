import type { ChatReply, SupabaseAdmin } from "./chat.types";
import { MSG_PREFIX } from "./chat.types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function boundedText(value: string, maximum: number): string {
  const cleaned = Array.from(value)
    .filter((character) => {
      const code = character.codePointAt(0)!;
      return code !== 127 && (code >= 32 || code === 9 || code === 10 || code === 13);
    })
    .join("")
    .trim();
  return Array.from(cleaned).slice(0, maximum).join("");
}

/** Only these four fields may cross the reply boundary, including for administrators. */
export function sanitizeChatReply(value: unknown): ChatReply | undefined {
  if (!value || typeof value !== "object") return undefined;
  const reply = value as Record<string, unknown>;
  if (
    typeof reply["id"] !== "string" ||
    !UUID.test(reply["id"]) ||
    typeof reply["sender_name"] !== "string" ||
    typeof reply["content"] !== "string" ||
    typeof reply["has_image"] !== "boolean"
  ) {
    return undefined;
  }
  return {
    id: reply["id"],
    sender_name: boundedText(reply["sender_name"], 64),
    content: boundedText(reply["content"], 240),
    has_image: reply["has_image"],
  };
}

/** Call only after authorizing the room; never search another room for a reference. */
export async function resolveChatReply(
  db: SupabaseAdmin,
  conversationId: string,
  replyToId: string | undefined,
): Promise<ChatReply | undefined> {
  if (!replyToId) return undefined;
  if (!UUID.test(replyToId)) throw new Error("Tin nhắn được trả lời không hợp lệ.");
  const code = `${MSG_PREFIX}${conversationId}`;
  for (let offset = 0; ; offset += 100) {
    const { data: rows, error } = await db
      .from("game_signals")
      .select("message")
      .eq("game_code", code)
      .ilike("message", `%${replyToId}%`)
      .order("id", { ascending: true })
      .range(offset, offset + 99);
    if (error) throw new Error("Không thể kiểm tra tin nhắn được trả lời. Vui lòng thử lại.");
    for (const row of rows ?? []) {
      let source: Record<string, unknown>;
      try {
        source = JSON.parse(row.message) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (
        !source ||
        source["id"] !== replyToId ||
        source["conversation_id"] !== conversationId ||
        source["game_code"] !== code ||
        source["msg_type"] !== "text" ||
        typeof source["sender_name"] !== "string" ||
        typeof source["content"] !== "string"
      ) {
        continue;
      }
      return sanitizeChatReply({
        id: source["id"],
        sender_name: source["sender_name"],
        content: source["content"],
        has_image: Boolean(source["image"] && typeof source["image"] === "object"),
      });
    }
    if (!rows || rows.length < 100) break;
  }
  throw new Error("Không tìm thấy tin nhắn để trả lời trong cuộc trò chuyện này.");
}
