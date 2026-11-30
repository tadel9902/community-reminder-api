import { assertEconomySettled } from "./event-journal.server";
import { questLedgerDb, type QuestEffectRow } from "../core/quest-ledger-db.server";
import { assertClanLease } from "../core/clan-lock.server";
import { getClanMembers, updateMemberFlair } from "../core/wov-client.server";
import { calculateUpdatedFlair } from "./flair-parser.server";

async function saveEffect(id: string, values: Partial<QuestEffectRow>): Promise<void> {
  const { error } = await questLedgerDb
    .from("clan_quest_effects")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("Không lưu được giao dịch số dư. Đã dừng để tránh tính lặp.");
}
export async function assertQuestFinancesSettled(clanId: string): Promise<void> {
  await assertEconomySettled(clanId);
  const { data, error } = await questLedgerDb
    .from("clan_quest_effects")
    .select("id")
    .eq("clan_id", clanId)
    .in("status", ["pending", "applying", "needs_review"])
    .limit(1);
  if (error || data?.length)
    throw new Error("Giao dịch Quest chưa đối chiếu xong; tạm dừng thao tác số dư khác.");
}

/** A retry writes the same absolute target, never computes another debit from an uncertain result. */
export async function applyQuestEffect(
  effect: QuestEffectRow,
  apiKey: string,
  token: string,
): Promise<boolean> {
  if (effect.status === "applied" || effect.status === "skipped") return true;
  if (effect.status === "needs_review") return false;
  await assertEconomySettled(effect.clan_id);
  await assertClanLease(effect.clan_id, token);
  const members = await getClanMembers(effect.clan_id, apiKey, true);
  const member = members.find((m) => String(m.playerId || m.id) === effect.player_id);
  if (!member) {
    await saveEffect(effect.id, { status: "skipped", last_error: "Đã rời Clan" });
    effect.status = "skipped";
    return true;
  }
  const current = member.flair ?? "";
  if (effect.status === "applying") {
    if (current === effect.after_flair) {
      await saveEffect(effect.id, { status: "applied" });
      effect.status = "applied";
      return true;
    }
    if (current !== effect.before_flair) {
      await saveEffect(effect.id, {
        status: "needs_review",
        last_error: "Số dư thay đổi trong lúc phản hồi game chưa rõ. Cần đối chiếu thủ công.",
      });
      return false;
    }
  } else {
    effect.before_flair = current;
    // Signed deltas allow a single replay-safe transaction for each effect kind.
    effect.after_flair = calculateUpdatedFlair(current, effect.gold, effect.gem, "ADD");
    await saveEffect(effect.id, {
      status: "applying",
      before_flair: effect.before_flair,
      after_flair: effect.after_flair,
    });
  }
  await assertClanLease(effect.clan_id, token);
  try {
    await updateMemberFlair(effect.clan_id, effect.player_id, effect.after_flair!, apiKey);
    const verified = await getClanMembers(effect.clan_id, apiKey, true);
    const latest = verified.find((m) => String(m.playerId || m.id) === effect.player_id);
    if ((latest?.flair ?? "") !== effect.after_flair) {
      await saveEffect(effect.id, {
        last_error: "Game chưa phản ánh số dư mới; chờ đối chiếu ở nhịp sau.",
      });
      return false;
    }
  } catch {
    await saveEffect(effect.id, {
      attempts: effect.attempts + 1,
      last_error: "Chưa xác nhận được kết quả ghi số dư; sẽ đối chiếu trước khi thử lại.",
    });
    return false;
  }
  await saveEffect(effect.id, {
    status: "applied",
    attempts: effect.attempts + 1,
    last_error: null,
  });
  effect.status = "applied";
  return true;
}

export async function processQuestEffects(
  runId: string,
  apiKey: string,
  token: string,
): Promise<{ complete: boolean; effects: QuestEffectRow[] }> {
  const { data, error } = await questLedgerDb
    .from("clan_quest_effects")
    .select("*")
    .eq("run_id", runId)
    .order("created_at");
  if (error) throw new Error("Không đọc được các khoản tính tiền Quest.");
  const effects = data ?? [];
  const priority = { fee: 0, reward: 1, penalty: 2 };
  effects.sort((a, b) => priority[a.kind] - priority[b.kind]);
  const blocked = new Set<string>();
  let complete = true;
  for (const effect of effects) {
    if (blocked.has(effect.player_id)) {
      complete = false;
      continue;
    }
    if (!(await applyQuestEffect(effect, apiKey, token))) {
      complete = false;
      blocked.add(effect.player_id);
    }
  }
  return { complete, effects };
}
