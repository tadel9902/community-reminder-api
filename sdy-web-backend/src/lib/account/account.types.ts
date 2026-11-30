/**
 * FUNCTION ANALYSIS
 * Location: src/lib/account/account.types.ts
 * Responsibility: Khai báo types và interfaces liên quan đến xác thực tài khoản và hồ sơ người dùng.
 * Reusability: Có, dùng cho useAuth, AuthLoginForm, AuthRegisterForm và các Server Functions liên quan.
 * Performance: Type-only, không ảnh hưởng bundle.
 */

export interface UserAuthProfile {
  id: string;
  username: string;
  email: string;
}

export interface UserAuthInfoResult {
  profile: UserAuthProfile | null;
  role: string;
}
