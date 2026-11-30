type Language = "vi" | "en";
const known: Record<string, [string, string]> = {
  "Hồ sơ đang dùng màu trong game.": [
    "Hồ sơ đang dùng màu trong game.",
    "This profile already uses its in-game colors.",
  ],
  "Hồ sơ đã được liên kết. Hãy liên hệ Live Support.": [
    "Hồ sơ đã được liên kết. Hãy liên hệ Live Support.",
    "This profile is already linked. Contact Live Support.",
  ],
  "Bạn chưa liên kết hồ sơ này.": [
    "Bạn chưa liên kết hồ sơ này.",
    "You have not linked this profile.",
  ],
  "Bạn thao tác quá nhanh. Vui lòng thử lại sau.": [
    "Bạn thao tác quá nhanh. Vui lòng thử lại sau.",
    "Too many attempts. Please try again later.",
  ],
  "Mã xác minh đã hết hạn hoặc không còn hợp lệ.": [
    "Mã xác minh đã hết hạn hoặc không còn hợp lệ.",
    "The verification code has expired or is no longer valid.",
  ],
  "Thông tin hồ sơ không hợp lệ.": ["Thông tin hồ sơ không hợp lệ.", "Invalid profile details."],
  "Hãy dùng liên kết một bài hát Spotify.": [
    "Hãy dùng liên kết một bài hát Spotify.",
    "Use a link to one Spotify track.",
  ],
  "Chưa tải được bài hát. Hãy kiểm tra liên kết hoặc thử lại.": [
    "Chưa tải được bài hát. Hãy kiểm tra liên kết hoặc thử lại.",
    "Could not load this track. Check the link or try again.",
  ],
  "Vui lòng đăng nhập để tiếp tục.": ["Vui lòng đăng nhập để tiếp tục.", "Sign in to continue."],
  "Chưa kiểm tra được hồ sơ game. Vui lòng thử lại sau.": [
    "Chưa kiểm tra được hồ sơ game. Vui lòng thử lại sau.",
    "Could not check the game profile. Please try again later.",
  ],
  "Không thể xác nhận đăng ký thông báo. Hãy tắt rồi bật lại thông báo.": [
    "Chưa xác nhận được đăng ký. Hãy tắt rồi bật lại thông báo.",
    "Cannot verify this subscription. Turn notifications off and on again.",
  ],
  "Trình duyệt chưa cho phép thông báo của website này.": [
    "Hãy cho phép thông báo trong cài đặt trình duyệt.",
    "Allow notifications in browser settings.",
  ],
  "Bộ nhận thông báo chưa hoạt động.": [
    "Thông báo chưa sẵn sàng. Hãy tải lại trang.",
    "Notifications are not ready. Reload the page.",
  ],
  "Không thể xác nhận thiết bị.": [
    "Chưa xác nhận được thiết bị. Hãy bật lại thông báo.",
    "Cannot verify this device. Enable notifications again.",
  ],
  "Hãy cho phép thông báo trong cài đặt trình duyệt của wovbotz.com.": [
    "Hãy cho phép thông báo trong cài đặt trình duyệt của wovbotz.com.",
    "Allow notifications for wovbotz.com in browser settings.",
  ],
  "Sai tài khoản hoặc mật khẩu.": [
    "Sai tài khoản hoặc mật khẩu.",
    "Incorrect username or password.",
  ],
  "Invalid login credentials": ["Sai tài khoản hoặc mật khẩu.", "Incorrect username or password."],
  "Email not confirmed": [
    "Bạn cần xác nhận email trước khi đăng nhập.",
    "Confirm your email before signing in.",
  ],
  "Không tìm thấy người dùng.": ["Không tìm thấy người chơi.", "Player not found."],
  "Địa chỉ thông báo không hợp lệ.": [
    "Trình duyệt chưa đăng ký được thông báo. Hãy thử bật lại.",
    "This browser could not register notifications. Try enabling them again.",
  ],
  "Không thể kết nối dịch vụ đăng nhập. Vui lòng thử lại.": [
    "Chưa kết nối được dịch vụ đăng nhập. Hãy thử lại.",
    "Cannot reach the sign-in service. Try again.",
  ],
  "Dịch vụ đăng nhập đang chậm hoặc không khả dụng. Vui lòng thử lại.": [
    "Dịch vụ đăng nhập đang chậm. Hãy thử lại.",
    "The sign-in service is taking too long. Try again.",
  ],
  "Đăng ký đang dùng khóa cũ. Hãy tắt rồi bật lại thông báo.": [
    "Hãy tắt rồi bật lại thông báo trên thiết bị này.",
    "Turn notifications off and on again on this device.",
  ],
  "Hệ thống nhận thông báo chưa sẵn sàng. Hãy tải lại trang.": [
    "Thông báo chưa sẵn sàng. Hãy tải lại trang.",
    "Notifications are not ready. Reload the page.",
  ],
};

/** Never echoes arbitrary provider, validation, SQL or network response text to the UI. */
export function publicErrorMessage(error: unknown, fallback?: string, language?: Language): string {
  const locale =
    language ??
    (typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "vi");
  const index = locale === "en" ? 1 : 0;
  const safeFallback =
    fallback ??
    ["Chưa thực hiện được. Vui lòng thử lại.", "Could not complete this action. Please try again."][
      index
    ]!;
  let message = "",
    name = "";
  try {
    if (typeof error === "string") message = error;
    else if (error && typeof error === "object") {
      const value = error as { message?: unknown; name?: unknown };
      if (typeof value.message === "string") message = value.message;
      if (typeof value.name === "string") name = value.name;
    }
  } catch {
    return safeFallback;
  }
  const entry = known[message];
  if (entry) return entry[index];
  if (["NotAllowedError", "PermissionDeniedError"].includes(name))
    return [
      "Quyền này đang bị chặn. Bạn có thể bật lại trong cài đặt trình duyệt.",
      "Permission is blocked. You can enable it in browser settings.",
    ][index]!;
  if (["AbortError", "TimeoutError"].includes(name))
    return ["Yêu cầu mất quá lâu. Hãy thử lại.", "The request timed out. Please try again."][
      index
    ]!;
  if (
    /^(Failed to fetch|fetch failed|NetworkError when attempting to fetch resource\.?|Load failed)$/.test(
      message,
    )
  )
    return [
      "Chưa kết nối được. Kiểm tra mạng rồi thử lại.",
      "Cannot connect. Check your connection and try again.",
    ][index]!;
  // The searched name is user content; do not echo it through an error message.
  if (/^Không tìm thấy người dùng "[^"\r\n]{1,100}"\.?$/.test(message))
    return ["Không tìm thấy người chơi.", "Player not found."][index]!;
  return safeFallback;
}
