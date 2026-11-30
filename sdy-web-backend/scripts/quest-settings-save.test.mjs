import test from "node:test";
import assert from "node:assert/strict";
import { questHarness } from "./helpers/quest-harness.mjs";

const userId = "11111111-1111-4111-8111-111111111111";

function settingsHook(save) {
  let invalidations = 0;
  const { useClanSettings } = questHarness({
    react: { useState: (initial) => [initial, () => {}], useEffect() {} },
    "@tanstack/react-query": {
      useMutation: (options) => ({
        isPending: false,
        mutateAsync: async () => {
          const result = await options.mutationFn();
          options.onSuccess?.(result);
          return result;
        },
      }),
      useQueryClient: () => ({ invalidateQueries: () => invalidations++ }),
    },
    "@/hooks/useAuth": { useAuth: () => ({ user: { id: userId } }) },
    "@/lib/autoskip": {
      ...questHarness().load("@/lib/autoskip/types"),
      saveClanBotSettings: save,
    },
  }).load("@/hooks/useClanSettings");
  return { model: useClanSettings("clan-a", null), invalidations: () => invalidations };
}

test("rejected database save rejects the mutation and does not reload saved settings", async () => {
  const h = settingsHook(async () => ({ success: false, message: "database rejected save" }));
  await assert.rejects(h.model.saveSettings(), /database rejected save/);
  assert.equal(h.invalidations(), 0);
});

test("clan lease conflict propagates without reporting a successful save", async () => {
  const error = new Error("Clan đang được xử lý. Vui lòng thử lại sau.");
  const h = settingsHook(async () => {
    throw error;
  });
  await assert.rejects(h.model.saveSettings(), (actual) => actual === error);
  assert.equal(h.invalidations(), 0);
});

test("validation rejection propagates without invalidating saved settings", async () => {
  const error = new Error("validation failed");
  const h = settingsHook(async () => {
    throw error;
  });
  await assert.rejects(h.model.saveSettings(), (actual) => actual === error);
  assert.equal(h.invalidations(), 0);
});

test("confirmed save sends notification changes and reloads persisted settings", async () => {
  const h = settingsHook(async ({ data }) => {
    assert.equal(data.clanId, "clan-a");
    assert.equal(data.userId, userId);
    assert.deepEqual(Object.keys(data.settings.notificationConfig), []);
    return { success: true, message: "saved" };
  });
  assert.equal((await h.model.saveSettings()).success, true);
  assert.equal(h.invalidations(), 1);
});

function saveView(saveSettings) {
  const slots = [];
  let index = 0;
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [
        slots[slot],
        (value) => {
          slots[slot] = value;
        },
      ];
    },
    useEffect() {},
    useRef: () => ({ current: null }),
  };
  const jsx = (type, props) => ({ type, props });
  const { AutoSettingsView } = questHarness(
    {
      react,
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/components/autoskip/quest-manage/auto-settings/AutoSettingsCategories": {
        AutoSettingsCategories() {},
      },
      "@/components/autoskip/quest-manage/auto-settings/SettingsOverviewCard": {
        SettingsOverviewCard() {},
      },
      "@/components/ui/button": { Button() {} },
      "@/lib/utils": { cn: (...args) => args.join(" ") },
    },
    { Error, setTimeout: () => 1, clearTimeout() {} },
  ).load("@/components/autoskip/quest-manage/auto-settings/AutoSettingsView");
  function render() {
    index = 0;
    return AutoSettingsView({
      clanId: "clan-a",
      initialSettings: null,
      model: { saveSettings, vipPlayers: [] },
    });
  }
  function findHandler(node) {
    if (!node || typeof node !== "object") return;
    if (node.props?.onClick?.name === "handleSaveAll") return node.props.onClick;
    for (const child of [node.props?.children].flat(Infinity)) {
      const handler = findHandler(child);
      if (handler) return handler;
    }
  }
  render();
  slots[0] = "edit";
  const handler = findHandler(render());
  assert.equal(typeof handler, "function");
  return { save: handler, success: () => slots[3], error: () => slots[4] };
}

test("failed save produces error state instead of success and can be retried", async () => {
  let fail = true;
  const h = saveView(async () => {
    if (fail) throw new Error("Clan đang được xử lý. Vui lòng thử lại sau.");
    return { success: true };
  });
  await h.save();
  assert.equal(h.success(), false);
  assert.ok(h.error().length > 0);
  fail = false;
  await h.save();
  assert.equal(h.success(), true);
  assert.equal(h.error().length, 0);
});

test("validation failure produces recoverable error state", async () => {
  const h = saveView(async () => {
    throw new Error("validation failed");
  });
  await h.save();
  assert.equal(h.success(), false);
  assert.ok(h.error().length > 0);
});

test("database rejection reaches the view as an error, never a successful save", async () => {
  const hook = settingsHook(async () => ({ success: false, message: "database rejected save" }));
  const view = saveView(hook.model.saveSettings);
  await view.save();
  assert.equal(view.success(), false);
  assert.ok(view.error().length > 0);
  assert.equal(hook.invalidations(), 0);
});
