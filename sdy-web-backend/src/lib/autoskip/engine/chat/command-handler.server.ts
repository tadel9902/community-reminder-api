/**
 * Clan Chat Command Handler cho Autoskip Worker
 * Lệnh: .check / !me, .links, .warning, .bet, .open quest N
 * Mỗi nhịp đọc chat nhiều lượt để phản hồi nhanh hơn.
 */

import type { ClanBotSettings, ClanQuestState } from "@/lib/autoskip/types";
import {
  getClanChatMessages,
  getClanMembers,
  getAvailableQuests,
  getQuestVotesMap,
  sendClanChatMessage,
  type WovChatMessage,
  type WovMemberItem,
} from "../core/wov-client.server";
import { openQuestForPlayers } from "../quest/quest-opener.server";
import {
  buildCheckReply,
  buildGeneralWarning,
  buildQuestWarning,
  buildXpWarning,
} from "./command-replies.server";

const COMMAND_PREFIXES = [".", "!"];
/**
 * Số lượt đọc chat trong một nhịp Cron:
 * Tối ưu về 1 pass (Fast Batch) để xử lý tức thời toàn bộ tin nhắn mới chưa đọc
 * mà không bao giờ gây Timeout trên Cloudflare Workers (thời lượng xử lý < 1 giây).
 */
const CHAT_PASSES = 1;
const CHAT_PASS_DELAY_MS = 1_000;
/** Số lệnh tối đa phục vụ cho mỗi người trong một nhịp */
const MAX_COMMANDS_PER_PLAYER = 3;

function findMember(members: WovMemberItem[], username: string): WovMemberItem | undefined {
  return members.find((m) => String(m.username || "").toLowerCase() === username.toLowerCase());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function reply(
  clanId: string,
  apiKey: string,
  text: string,
  errors: string[],
): Promise<void> {
  if (!text.trim()) return;
  try {
    await sendClanChatMessage(clanId, text, apiKey);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
}

interface CommandContext {
  clanId: string;
  apiKey: string;
  settings: ClanBotSettings;
  questState: ClanQuestState;
  leaderId: string | null;
  members: WovMemberItem[];
  errors: string[];
}

/** Xử lý một tin nhắn lệnh; trả về true nếu đã nhận diện được lệnh */
async function handleMessage(ctx: CommandContext, msg: WovChatMessage): Promise<boolean> {
  const { clanId, apiKey, settings, questState, leaderId, members, errors } = ctx;
  const content = (msg.msg || "").trim();
  const lower = content.toLowerCase();
  const senderUsername = msg.playerUsername || "";
  const commands = settings.commandConfig;

  if (lower === ".links" && commands?.links?.enabled) {
    const items = (commands.links.items || [])
      .filter((i) => i.active && i.content)
      .map((i) => i.content);
    if (items.length > 0) {
      await reply(clanId, apiKey, items.join("\n"), errors);
    }
    return true;
  }

  if ((lower.startsWith(".check") || lower === "!me") && commands?.check?.enabled) {
    const targetName = lower === "!me" ? null : content.replace(/^\.check/i, "").trim() || null;
    const text = await buildCheckReply(
      clanId,
      apiKey,
      settings,
      members,
      senderUsername,
      targetName,
      leaderId,
    );
    if (text) await reply(clanId, apiKey, text, errors);
    return true;
  }

  if (lower.startsWith(".warning") && commands?.warning?.enabled) {
    const general = buildGeneralWarning(settings);
    if (general) await reply(clanId, apiKey, general, errors);

    const xpWarning = await buildXpWarning(clanId, settings, leaderId);
    if (xpWarning) {
      await reply(clanId, apiKey, xpWarning.message, errors);
      if (xpWarning.tagLine) await reply(clanId, apiKey, xpWarning.tagLine, errors);
    }

    const questWarning = await buildQuestWarning(clanId, apiKey, settings, members, leaderId);
    if (questWarning) await reply(clanId, apiKey, questWarning, errors);
    return true;
  }

  if (lower.startsWith(".bet") && commands?.bet?.enabled) {
    const { processBet } = await import("./bet-command.server");
    const deliveryError = await processBet(
      clanId,
      apiKey,
      msg,
      commands.bet.maxAmount || 0,
      questState.executionToken,
    );
    if (deliveryError) errors.push(deliveryError);

    return true;
  }

  if (lower.startsWith(".open quest") && commands?.openQuest?.enabled) {
    const sender = findMember(members, senderUsername);
    const senderId = String(sender?.playerId || sender?.id || "");
    const isCoLeader = sender?.["isCoLeader"] === true;
    if (!leaderId || (senderId !== leaderId && !isCoLeader)) {
      await reply(clanId, apiKey, "🔒 Chỉ trưởng hoặc phó Clan được dùng lệnh mở Quest.", errors);
      return true;
    }
    if (questState.status === "RUNNING" || questState.activeQuest.id) {
      await reply(clanId, apiKey, "⏳ Clan đang có Quest chạy, không thể mở Quest mới.", errors);
      return true;
    }

    const questNumber = Number((lower.match(/\.open quest\s+(\d+)/) || [])[1] || 0);
    if (questNumber <= 0) {
      await reply(clanId, apiKey, "Cú pháp: .open quest 1", errors);
      return true;
    }

    const available = await getAvailableQuests(clanId, apiKey).catch(() => []);
    const quest = available[questNumber - 1];
    const questId = String(quest?.id || "");
    if (!questId) {
      await reply(
        clanId,
        apiKey,
        `Không tìm thấy Quest số ${questNumber} (Clan đang có ${available.length} Quest).`,
        errors,
      );
      return true;
    }

    const votesMap: Record<string, string[]> = await getQuestVotesMap(clanId, apiKey).catch(
      () => ({}),
    );

    const result = await openQuestForPlayers({
      clanId,
      apiKey,
      settings,
      leaderId,
      questId,
      questStt: questNumber,
      playerIds: votesMap[questId] || [],
      lockToken: questState.executionToken!,
    });

    await reply(clanId, apiKey, result.message, errors);

    if (result.success) {
      questState.status = "RUNNING";
      questState.activeQuest = {
        id: questId,
        stt: questNumber,
        type: result.questType,
        status: "RUNNING",
        participants: result.participants,
        operationId: result.operationId,
      };
      questState.phaseStartTime = new Date().toISOString();
    }
    return true;
  }

  return false;
}

/** Đọc các lệnh mới sau mốc thời gian và xử lý theo thứ tự */
async function runOnePass(
  ctx: CommandContext,
  sinceMs: number,
  usage: Map<string, number>,
): Promise<number> {
  let chatMessages: WovChatMessage[] = [];
  try {
    chatMessages = await getClanChatMessages(ctx.clanId, ctx.apiKey);
  } catch (err) {
    ctx.errors.push(err instanceof Error ? err.message : String(err));
    return sinceMs;
  }

  if (!Array.isArray(chatMessages) || chatMessages.length === 0) return sinceMs;

  const newMessages = chatMessages
    .filter((msg) => {
      const content = (msg.msg || "").trim();
      if (!content || !msg.date) return false;
      if (new Date(msg.date).getTime() <= sinceMs) return false;
      return COMMAND_PREFIXES.some((p) => content.startsWith(p));
    })
    .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  let latest = sinceMs;

  for (const msg of newMessages) {
    const msgTime = new Date(msg.date || 0).getTime();
    if (msgTime > latest) latest = msgTime;

    const sender = (msg.playerUsername || "").toLowerCase();
    const used = usage.get(sender) || 0;
    if (used >= MAX_COMMANDS_PER_PLAYER) continue;

    const handled = await handleMessage(ctx, msg);
    if (handled) usage.set(sender, used + 1);
  }

  return latest;
}

export async function processChatCommands(
  clanId: string,
  apiKey: string,
  settings: ClanBotSettings,
  questState: ClanQuestState,
  leaderId: string | null,
  lastChatTime?: string | null,
): Promise<{ newChatTime: string; sendErrors: string[] }> {
  let members: WovMemberItem[] = [];
  try {
    members = await getClanMembers(clanId, apiKey);
  } catch (err) {
    void err;
  }

  const ctx: CommandContext = {
    clanId,
    apiKey,
    settings,
    questState,
    leaderId,
    members,
    errors: [],
  };

  let cursorMs = lastChatTime ? new Date(lastChatTime).getTime() : Date.now() - 60_000;

  for (let pass = 0; pass < CHAT_PASSES; pass += 1) {
    if (pass > 0) await sleep(CHAT_PASS_DELAY_MS);
    // Mỗi lượt cho phép mỗi người dùng thêm lệnh mới, chống spam trong cùng lượt
    cursorMs = await runOnePass(ctx, cursorMs, new Map<string, number>());
  }

  return { newChatTime: new Date(cursorMs).toISOString(), sendErrors: ctx.errors };
}
