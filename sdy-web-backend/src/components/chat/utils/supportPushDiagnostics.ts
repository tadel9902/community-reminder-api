import { pushRegistration } from "./supportPush";

export type PushReceipt = {
  receivedAt: number;
  displayedAt: number | null;
  error: string | null;
  deliveryId?: string;
};
export function parsePushReceipt(value: unknown): PushReceipt | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  return typeof entry["receivedAt"] === "number" &&
    (entry["displayedAt"] === null || typeof entry["displayedAt"] === "number") &&
    (entry["error"] === null || typeof entry["error"] === "string")
    ? (entry as PushReceipt)
    : null;
}
export async function readPushReceipt(): Promise<PushReceipt | null> {
  if (!("caches" in window)) return null;
  const cache = await caches.open("support-push-diagnostics-v1");
  const response = await cache.match(
    new URL("/__support_push_diagnostics__/push", location.origin).href,
  );
  return response ? parsePushReceipt(await response.json()) : null;
}

function waitForActivation(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      worker.removeEventListener("statechange", changed);
      if (error) reject(error);
      else resolve();
    };
    const changed = () => {
      if (worker.state === "activated") finish();
      if (worker.state === "redundant") finish(new Error("Bản thông báo mới chưa khởi động được."));
    };
    const timer = setTimeout(
      () => finish(new Error("Bản thông báo đang cập nhật. Hãy tải lại trang rồi kiểm tra.")),
      8000,
    );
    worker.addEventListener("statechange", changed);
    changed();
  });
}

export async function showLocalPushTest(): Promise<PushReceipt> {
  if (Notification.permission !== "granted")
    throw new Error("Trình duyệt chưa cho phép thông báo của website này.");
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  const registration = await Promise.race([
    pushRegistration(),
    new Promise<never>((_resolve, reject) => {
      startupTimer = setTimeout(
        () =>
          reject(
            new Error("Bộ nhận thông báo chưa khởi động. Hãy kiểm tra kết nối và tải lại website."),
          ),
        10_000,
      );
    }),
  ]).finally(() => clearTimeout(startupTimer));
  const pendingWorker = registration.installing ?? registration.waiting;
  if (pendingWorker) await waitForActivation(pendingWorker);
  const worker = registration.active;
  if (!worker) throw new Error("Bộ nhận thông báo chưa hoạt động.");
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const finish = (error: Error | null, receipt?: PushReceipt) => {
      clearTimeout(timer);
      channel.port1.close();
      channel.port2.close();
      if (error) reject(error);
      else resolve(receipt!);
    };
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            "Bản kiểm tra chưa được tải trên thiết bị. Hãy tải lại website sau khi Publish.",
          ),
        ),
      8000,
    );
    channel.port1.onmessage = (event) => {
      const receipt = parsePushReceipt(event.data);
      if (event.data?.version !== 1 || !receipt)
        finish(new Error("Phản hồi kiểm tra không hợp lệ."));
      else finish(null, receipt);
    };
    try {
      worker.postMessage({ type: "support-local-test" }, [channel.port2]);
    } catch {
      finish(new Error("Không liên lạc được với bộ nhận thông báo."));
    }
  });
}
