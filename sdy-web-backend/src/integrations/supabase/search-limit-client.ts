import {
  parseSearchLimit,
  searchLimitMessage,
  searchLimitRemaining,
  type SearchLimit,
} from "./search-limit";

export const SEARCH_LIMIT_EVENT = "sdy:search-limit";
let currentLimit: SearchLimit | null = null;
let currentScope: string | null = null;

export function getSearchLimit() {
  return currentLimit;
}

function notifyLimit(limit: SearchLimit) {
  currentLimit = currentLimit && currentLimit.retryAt > limit.retryAt ? currentLimit : limit;
  window.dispatchEvent(new CustomEvent(SEARCH_LIMIT_EVENT, { detail: currentLimit }));
}

export function enforceSearchCooldown(scope: string) {
  if (scope !== currentScope) {
    currentScope = scope;
    currentLimit = null;
  }
  if (currentLimit && searchLimitRemaining(currentLimit) > 0) {
    notifyLimit(currentLimit);
    throw new Error(searchLimitMessage(currentLimit).replace(/ \[SDY_SEARCH_LIMIT:.*\]$/, ""));
  }
}

export function notifySearchLimit(error: unknown, scope: string) {
  const limit = parseSearchLimit(error);
  if (!limit) return error;
  if (scope === currentScope) notifyLimit(limit);
  return new Error(searchLimitMessage(limit).replace(/ \[SDY_SEARCH_LIMIT:.*\]$/, ""));
}
