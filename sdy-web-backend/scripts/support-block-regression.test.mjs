import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

test("guest cannot bypass a device block by claiming an admin display name", async () => {
  const db = {
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        ilike() {
          return this;
        },
        order() {
          return this;
        },
        maybeSingle: async () => ({ data: { id: "admin" } }),
        then(resolve) {
          resolve({
            data:
              table === "user_roles"
                ? [{ role: "admin" }]
                : [
                    {
                      message: JSON.stringify({
                        is_active: true,
                        device_fingerprint: "blocked-device",
                        target_id: "blocked-device",
                        target_name: "original",
                        reason: "blocked",
                      }),
                    },
                  ],
          });
        },
      };
    },
  };
  const utils = questHarness().load("@/lib/chat/chat.server.utils");
  const result = await utils.checkIsBlockedInternal(db, {
    senderName: "Admin",
    deviceFingerprint: "blocked-device",
  });
  assert.equal(result.isBlocked, true);
});
