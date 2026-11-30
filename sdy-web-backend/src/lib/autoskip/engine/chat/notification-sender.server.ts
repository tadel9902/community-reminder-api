/**
 * Notification Sender cho Autoskip Worker
 * Chèn biến động và gửi tin nhắn lên Clan Chat game.
 */

import { sendClanChatMessage } from "../core/wov-client.server";

export function formatMessageTemplate(
  template: string,
  data: Record<string, string | number>,
): string {
  if (!template) return "";
  return template.replace(/{(\w+)}/g, (match, key) => {
    return typeof data[key] !== "undefined" ? String(data[key]) : match;
  });
}

export async function sendBotNotification(
  clanId: string,
  apiKey: string,
  config: { enabled?: boolean; messages?: string[]; message?: string } | null | undefined,
  data: Record<string, string | number>,
): Promise<boolean> {
  if (!config || !config.enabled) return false;

  let template = "";

  // Chọn ngẫu nhiên từ danh sách messages
  if (Array.isArray(config.messages) && config.messages.length > 0) {
    const validMessages = config.messages.filter((msg) => msg && msg.trim() !== "");
    if (validMessages.length > 0) {
      const randomIndex = Math.floor(Math.random() * validMessages.length);
      template = validMessages[randomIndex] || "";
    }
  }

  // Fallback mẫu đơn
  if (!template && config.message && typeof config.message === "string") {
    template = config.message;
  }

  if (!template || !template.trim()) return false;

  const formattedMessage = formatMessageTemplate(template, data);
  if (!formattedMessage.trim()) return false;

  try {
    await sendClanChatMessage(clanId, formattedMessage, apiKey);
    return true;
  } catch {
    return false;
  }
}
