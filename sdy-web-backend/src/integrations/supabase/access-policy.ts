/** A client-supplied identifier never establishes the caller's identity. */
export function assertUserScope(authenticatedUserId: string, data: unknown): void {
  if (data && typeof data === "object" && "userId" in data) {
    if (data.userId !== authenticatedUserId) {
      throw new Error("403 Forbidden: User scope mismatch");
    }
  }
}
