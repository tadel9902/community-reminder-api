import { processQuestEffects } from "./quest-effects.server";
import { parseBalance, formatShorthand } from "./flair-parser.server";
export interface FlairChargeLine {
  playerId: string;
  name: string;
  gold: number;
  gem: number;
  balanceAfter: number;
  isDebt: boolean;
}
export interface FlairChargeResult {
  charged: FlairChargeLine[];
  failed: Array<{ playerId: string; name: string; error: string }>;
}
export async function chargeQuestFee(params: {
  clanId: string;
  apiKey: string;
  playerIds: string[];
  price: number;
  isGem: boolean;
  leaderId: string | null;
  runId: string;
  lockToken: string;
}): Promise<FlairChargeResult> {
  const { effects } = await processQuestEffects(params.runId, params.apiKey, params.lockToken);
  const charged: FlairChargeLine[] = [];
  const failed: FlairChargeResult["failed"] = [];
  for (const effect of effects.filter((e) => e.kind === "fee")) {
    if (effect.status === "applied") {
      const balance = parseBalance(effect.after_flair);
      const balanceAfter = effect.gem ? balance.gem : balance.gold;
      charged.push({
        playerId: effect.player_id,
        name: effect.player_name,
        gold: -effect.gold,
        gem: -effect.gem,
        balanceAfter,
        isDebt: balanceAfter < 0,
      });
    } else if (effect.status !== "skipped")
      failed.push({
        playerId: effect.player_id,
        name: effect.player_name,
        error: effect.last_error || "Đang đối chiếu giao dịch",
      });
  }
  return { charged, failed };
}
/** Mô tả ngắn cho hộp kết quả: "Tên: -500🪙 (nợ)" */
export function describeChargeLine(line: FlairChargeLine): string {
  const amount =
    line.gem > 0 ? `${formatShorthand(line.gem)}💎` : `${formatShorthand(line.gold)}🪙`;
  return `${line.name}: -${amount}${line.isDebt ? " (đang nợ)" : ""}`;
}
