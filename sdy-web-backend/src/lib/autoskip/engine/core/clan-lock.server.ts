import { questLedgerDb } from "./quest-ledger-db.server";
export async function acquireClanTickLock(clanId: string): Promise<string | null> {
  const token = crypto.randomUUID();
  const { data, error } = await questLedgerDb.rpc("acquire_clan_execution_lease", {
    p_clan_id: clanId,
    p_token: token,
  });
  if (error) throw new Error("Không lấy được khóa xử lý Clan.");
  return data ? token : null;
}
export async function assertClanLease(clanId: string, token: string): Promise<void> {
  const { data, error } = await questLedgerDb.rpc("renew_clan_execution_lease", {
    p_clan_id: clanId,
    p_token: token,
  });
  if (error || !data)
    throw new Error("Khóa xử lý Clan đã hết hạn. Đã dừng thao tác để tránh xử lý trùng.");
}
export async function releaseClanTickLock(clanId: string, token: string): Promise<void> {
  const { error } = await questLedgerDb.rpc("release_clan_execution_lease", {
    p_clan_id: clanId,
    p_token: token,
  });
  if (error) throw new Error("Không nhả được khóa xử lý Clan.");
}
export function keepClanLeaseAlive(clanId: string, token: string): () => void {
  const timer = setInterval(() => {
    void assertClanLease(clanId, token).catch(() => {});
  }, 20_000);
  return () => clearInterval(timer);
}
export async function withClanLock<T>(
  clanId: string,
  work: (token: string) => Promise<T>,
): Promise<T> {
  const token = await acquireClanTickLock(clanId);
  if (!token) throw new Error("Clan đang được xử lý. Vui lòng thử lại sau.");
  const stop = keepClanLeaseAlive(clanId, token);
  try {
    return await work(token);
  } finally {
    stop();
    await releaseClanTickLock(clanId, token);
  }
}
