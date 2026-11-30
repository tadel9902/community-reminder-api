import { createContext } from "react";
import type { Session, User } from "@supabase/supabase-js";
type Profile = { id: string; username: string; email: string };

export type AuthState = {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: string | null;
  isAdmin: boolean;
  loading: boolean;
  error: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

export const AuthContext = createContext<AuthState | null>(null);
