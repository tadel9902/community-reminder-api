/**
 * Barrel export trung tâm cho toàn bộ module Autoskip (SDY Project)
 *
 * Cấu trúc module:
 * 1. Types & Constants: `./types`
 * 2. Server Guards & Settings: `./guards`
 * 3. Client-Facing Server Functions (RPC): `./functions`
 *
 * Lưu ý: Worker Engine chạy nền phía Server được xuất riêng
 * tại `@/lib/autoskip/engine` để đảm bảo ranh giới Client - Server.
 */

export * from "./types";
export * from "./functions";
export {
  changeBasicClan,
  findBasicClans,
  getBasicTickLog,
  listBasicClans,
  saveBasicClan,
} from "./functions/autoskip-basic.functions";
