import type { QuestOpenStage, QuestOpenReason, QuestOpenSkipped } from "../../types";
import { questReasonMessage } from "../../types";
import type { OpenQuestResult } from "./quest-opener.server";
/** Bóc mã lỗi + phản hồi gốc để ghi log kỹ thuật (không đưa thẳng lên UI) */
export function errorLog(stage: QuestOpenStage, err: unknown): string {
  const status = (err as { status?: number } | null)?.status;
  const body = (err as { body?: string } | null)?.body;
  const msg = err instanceof Error ? err.message : String(err);
  return [
    `stage=${stage}`,
    typeof status === "number" ? `status=${status}` : null,
    `message=${msg}`,
    body ? `body=${body.slice(0, 500)}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
}

export function failure(params: {
  stage: QuestOpenStage;
  reason: QuestOpenReason;
  transient: boolean;
  questStt: number | null;
  questType: "GOLD" | "GEM";
  log?: string | undefined;
  skipped?: QuestOpenSkipped[];
  participants?: string[];
}): OpenQuestResult {
  return {
    success: false,
    transient: params.transient,
    message: questReasonMessage(params.reason),
    questStt: params.questStt,
    questType: params.questType,
    participants: params.participants ?? [],
    detail: {
      stage: params.stage,
      reason: params.reason,
      log: params.log,
      questStt: params.questStt,
      questType: params.questType,
      skipped: params.skipped ?? [],
    },
  };
}
