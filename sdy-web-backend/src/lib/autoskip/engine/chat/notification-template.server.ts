import { formatMessageTemplate } from "./notification-sender.server";
export function notificationText(
  config: { enabled?: boolean; messages?: string[]; message?: string } | null | undefined,
  values: Record<string, string | number>,
): string {
  if (!config?.enabled) return "";
  const templates = config.messages?.filter((m) => m.trim()) ?? [];
  const template = templates.length
    ? templates[Math.floor(Math.random() * templates.length)]
    : config.message;
  return formatMessageTemplate(template || "", values);
}
