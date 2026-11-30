export type SupportPushFailure =
  | "ENDPOINT_INVALID"
  | "CONFIG_MISSING"
  | "PUBLIC_KEY_FORMAT"
  | "PRIVATE_KEY_FORMAT"
  | "SIGNING_FAILED"
  | "KEY_PAIR_MISMATCH"
  | "REQUEST_TIMEOUT"
  | "REQUEST_FAILED";

export class SupportPushError extends Error {
  constructor(public readonly code: SupportPushFailure) {
    super(code);
    this.name = "SupportPushError";
  }
}

const messages: Record<SupportPushFailure, string> = {
  ENDPOINT_INVALID: "Địa chỉ nhận thông báo của thiết bị không hợp lệ.",
  CONFIG_MISSING: "Máy chủ thiếu SUPPORT_PUSH_PUBLIC_KEY hoặc SUPPORT_PUSH_PRIVATE_KEY.",
  PUBLIC_KEY_FORMAT:
    "SUPPORT_PUSH_PUBLIC_KEY trên Lovable sai định dạng. Cần đúng 87 ký tự base64url, chỉ lấy giá trị sau dấu = trong file khóa.",
  PRIVATE_KEY_FORMAT:
    "SUPPORT_PUSH_PRIVATE_KEY trên Lovable sai định dạng. Cần đúng 43 ký tự base64url, chỉ lấy giá trị sau dấu = trong file khóa.",
  SIGNING_FAILED:
    "Máy chủ không ký được yêu cầu thông báo. Cần kiểm tra giá trị khóa riêng và cặp khóa trên Lovable.",
  KEY_PAIR_MISMATCH:
    "Hai khóa thông báo trên Lovable không cùng một cặp. Cần lấy cả hai từ cùng file khóa.",
  REQUEST_TIMEOUT: "Máy chủ đã ký được yêu cầu nhưng kết nối dịch vụ thông báo quá hạn.",
  REQUEST_FAILED: "Máy chủ đã ký được yêu cầu nhưng lỗi kết nối dịch vụ thông báo.",
};

export function supportPushFailureMessage(error: unknown): string {
  if (error instanceof SupportPushError) return `${messages[error.code]} [${error.code}]`;
  return "Lỗi gửi thông báo chưa phân loại. Cần xem log máy chủ [UNKNOWN].";
}
