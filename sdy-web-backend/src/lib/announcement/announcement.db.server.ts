import type { SupabaseClient } from "@supabase/supabase-js";
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
type AssetRow = {
  id: string;
  path: string;
  width: number;
  height: number;
  bytes: number;
  created_by: string;
  created_at: string;
};
type ManageArgs = {
  p_operation: string;
  p_actor: string;
  p_payload?: Json;
  p_expected?: string | null;
  p_starts?: string | null;
  p_ends?: string | null;
  p_version?: string;
  p_enabled?: boolean;
};
type AnnouncementDatabase = {
  public: {
    Tables: {
      announcement_assets: {
        Row: AssetRow;
        Insert: Omit<AssetRow, "created_at">;
        Update: Partial<AssetRow>;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
    Functions: {
      active_hesai_announcement_version: { Args: Record<never, never>; Returns: Json };
      hesai_announcement_workspace: { Args: Record<never, never>; Returns: Json };
      manage_hesai_announcement: { Args: ManageArgs; Returns: undefined };
      active_announcement_version: { Args: Record<never, never>; Returns: Json };
      announcement_workspace: { Args: Record<never, never>; Returns: Json };
      manage_announcement: { Args: ManageArgs; Returns: undefined };
    };
  };
};
export const announcementDb = supabaseAdmin as unknown as SupabaseClient<AnnouncementDatabase>;
