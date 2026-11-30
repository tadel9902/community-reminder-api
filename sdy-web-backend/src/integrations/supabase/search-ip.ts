/** Group IPv6 addresses by /64 so changing the device suffix cannot reset quotas. */
export function normalizeSearchIp(value: string | null): string {
  const ip = value?.trim() ?? "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    return parts.every((part) => part <= 255) ? parts.join(".") : "unknown";
  }
  try {
    const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
    const [left, right] = canonical.split("::");
    const leading = left ? left.split(":") : [];
    const trailing = right ? right.split(":") : [];
    const parts =
      right === undefined
        ? leading
        : [...leading, ...Array(8 - leading.length - trailing.length).fill("0"), ...trailing];
    return `${parts
      .slice(0, 4)
      .map((part) => part.padStart(4, "0"))
      .join(":")}::/64`;
  } catch {
    return "unknown";
  }
}

/** Log only search fields; never serialize request bodies, passwords or tokens. */
export function summarizeSearchInput(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const fields = data as Record<string, unknown>;
  for (const key of ["username", "query", "id"] as const) {
    const value = fields[key];
    if (typeof value === "string") return value.slice(0, 128);
  }
  if ("names" in data && Array.isArray(data.names)) {
    return data.names
      .filter((name): name is string => typeof name === "string")
      .slice(0, 5)
      .join(", ")
      .slice(0, 128);
  }
  return "";
}
