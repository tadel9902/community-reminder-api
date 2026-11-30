export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      about_profile: {
        Row: {
          bio: string
          contact_email: string | null
          id: string
          name: string
          quote: string | null
          skills: string[] | null
          social_links: Json | null
          status_text: string | null
          status_type: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          bio?: string
          contact_email?: string | null
          id?: string
          name?: string
          quote?: string | null
          skills?: string[] | null
          social_links?: Json | null
          status_text?: string | null
          status_type?: string | null
          title?: string
          updated_at?: string | null
        }
        Update: {
          bio?: string
          contact_email?: string | null
          id?: string
          name?: string
          quote?: string | null
          skills?: string[] | null
          social_links?: Json | null
          status_text?: string | null
          status_type?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      announcement_assets: {
        Row: {
          bytes: number
          created_at: string
          created_by: string
          height: number
          id: string
          path: string
          width: number
        }
        Insert: {
          bytes: number
          created_at?: string
          created_by: string
          height: number
          id?: string
          path: string
          width: number
        }
        Update: {
          bytes?: number
          created_at?: string
          created_by?: string
          height?: number
          id?: string
          path?: string
          width?: number
        }
        Relationships: []
      }
      announcement_state: {
        Row: {
          announcement_id: string
          draft: Json | null
          draft_updated_at: string | null
          enabled: boolean
          singleton: boolean
          updated_by: string | null
          version_counter: number
        }
        Insert: {
          announcement_id: string
          draft?: Json | null
          draft_updated_at?: string | null
          enabled?: boolean
          singleton?: boolean
          updated_by?: string | null
          version_counter?: number
        }
        Update: {
          announcement_id?: string
          draft?: Json | null
          draft_updated_at?: string | null
          enabled?: boolean
          singleton?: boolean
          updated_by?: string | null
          version_counter?: number
        }
        Relationships: [
          {
            foreignKeyName: "announcement_state_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "system_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_versions: {
        Row: {
          announcement_id: string
          cancelled_at: string | null
          ends_at: string | null
          id: string
          legacy_updated_at: string | null
          payload: Json
          published_at: string
          published_by: string | null
          starts_at: string
          version: number
        }
        Insert: {
          announcement_id: string
          cancelled_at?: string | null
          ends_at?: string | null
          id?: string
          legacy_updated_at?: string | null
          payload: Json
          published_at?: string
          published_by?: string | null
          starts_at: string
          version: number
        }
        Update: {
          announcement_id?: string
          cancelled_at?: string | null
          ends_at?: string | null
          id?: string
          legacy_updated_at?: string | null
          payload?: Json
          published_at?: string
          published_by?: string | null
          starts_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "announcement_versions_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "system_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      autoskip_basic_clans: {
        Row: {
          api_key: string;
          clan_id: string;
          clan_name: string;
          enabled: boolean;
          user_id: string;
        };
        Insert: {
          api_key: string;
          clan_id: string;
          clan_name: string;
          enabled?: boolean;
          user_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["autoskip_basic_clans"]["Insert"]>;
        Relationships: [];
      };
      autoskip_keys: {
        Row: {
          activated_at: string | null
          created_at: string
          duration: string
          expires_at: string | null
          id: string
          is_used: boolean
          key_code: string
          original_activated_at: string | null
          user_id: string | null
        }
        Insert: {
          activated_at?: string | null
          created_at?: string
          duration?: string
          expires_at?: string | null
          id?: string
          is_used?: boolean
          key_code: string
          original_activated_at?: string | null
          user_id?: string | null
        }
        Update: {
          activated_at?: string | null
          created_at?: string
          duration?: string
          expires_at?: string | null
          id?: string
          is_used?: boolean
          key_code?: string
          original_activated_at?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      autoskip_tick_logs: {
        Row: {
          created_at: string
          duration_ms: number
          error_count: number
          id: string
          ran_at: string
          results: Json
          total_clans: number
        }
        Insert: {
          created_at?: string
          duration_ms?: number
          error_count?: number
          id?: string
          ran_at?: string
          results?: Json
          total_clans?: number
        }
        Update: {
          created_at?: string
          duration_ms?: number
          error_count?: number
          id?: string
          ran_at?: string
          results?: Json
          total_clans?: number
        }
        Relationships: []
      }
      clan_bet_logs: {
        Row: {
          amount: number
          balance_after: number
          clan_id: string
          created_at: string
          event_id: string | null
          id: string
          player_id: string
          result: string
          username: string
        }
        Insert: {
          amount?: number
          balance_after?: number
          clan_id: string
          created_at?: string
          event_id?: string | null
          id?: string
          player_id: string
          result?: string
          username?: string
        }
        Update: {
          amount?: number
          balance_after?: number
          clan_id?: string
          created_at?: string
          event_id?: string | null
          id?: string
          player_id?: string
          result?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "clan_bet_logs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "clan_economy_events"
            referencedColumns: ["id"]
          },
        ]
      }
      clan_bot_settings: {
        Row: {
          allow_debt: boolean
          auto_flair: boolean
          auto_skip: boolean
          clan_id: string
          command_config: Json
          debt_config: Json
          id: string
          notification_config: Json
          price_config: Json
          top_xp_reward: Json
          updated_at: string
          user_id: string
          vip_config: Json
          vote_config: Json
        }
        Insert: {
          allow_debt?: boolean
          auto_flair?: boolean
          auto_skip?: boolean
          clan_id: string
          command_config?: Json
          debt_config?: Json
          id?: string
          notification_config?: Json
          price_config?: Json
          top_xp_reward?: Json
          updated_at?: string
          user_id: string
          vip_config?: Json
          vote_config?: Json
        }
        Update: {
          allow_debt?: boolean
          auto_flair?: boolean
          auto_skip?: boolean
          clan_id?: string
          command_config?: Json
          debt_config?: Json
          id?: string
          notification_config?: Json
          price_config?: Json
          top_xp_reward?: Json
          updated_at?: string
          user_id?: string
          vip_config?: Json
          vote_config?: Json
        }
        Relationships: []
      }
      clan_economy_events: {
        Row: {
          after_flair: string | null
          before_flair: string | null
          clan_id: string
          created_at: string
          delivery: string
          delivery_attempts: number
          event_key: string
          gem: number
          gold: number
          id: string
          kind: string
          message: string
          player_id: string | null
          player_name: string
          retry_after: string | null
          status: string
          updated_at: string
        }
        Insert: {
          after_flair?: string | null
          before_flair?: string | null
          clan_id: string
          created_at?: string
          delivery?: string
          delivery_attempts?: number
          event_key: string
          gem?: number
          gold?: number
          id?: string
          kind: string
          message?: string
          player_id?: string | null
          player_name?: string
          retry_after?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          after_flair?: string | null
          before_flair?: string | null
          clan_id?: string
          created_at?: string
          delivery?: string
          delivery_attempts?: number
          event_key?: string
          gem?: number
          gold?: number
          id?: string
          kind?: string
          message?: string
          player_id?: string | null
          player_name?: string
          retry_after?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      clan_execution_leases: {
        Row: {
          clan_id: string
          expires_at: string
          token: string
        }
        Insert: {
          clan_id: string
          expires_at: string
          token: string
        }
        Update: {
          clan_id?: string
          expires_at?: string
          token?: string
        }
        Relationships: []
      }
      clan_quest_effects: {
        Row: {
          after_flair: string | null
          attempts: number
          before_flair: string | null
          clan_id: string
          created_at: string
          gem: number
          gold: number
          id: string
          kind: string
          last_error: string | null
          player_id: string
          player_name: string
          run_id: string
          status: string
          updated_at: string
        }
        Insert: {
          after_flair?: string | null
          attempts?: number
          before_flair?: string | null
          clan_id: string
          created_at?: string
          gem?: number
          gold?: number
          id?: string
          kind: string
          last_error?: string | null
          player_id: string
          player_name: string
          run_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          after_flair?: string | null
          attempts?: number
          before_flair?: string | null
          clan_id?: string
          created_at?: string
          gem?: number
          gold?: number
          id?: string
          kind?: string
          last_error?: string | null
          player_id?: string
          player_name?: string
          run_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clan_quest_effects_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "clan_quest_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      clan_quest_runs: {
        Row: {
          clan_id: string
          id: string
          last_error: string | null
          missing_since: string | null
          payload: Json
          quest_id: string
          schedule_id: string | null
          stage: string
          started_at: string
          updated_at: string
        }
        Insert: {
          clan_id: string
          id?: string
          last_error?: string | null
          missing_since?: string | null
          payload: Json
          quest_id: string
          schedule_id?: string | null
          stage: string
          started_at?: string
          updated_at?: string
        }
        Update: {
          clan_id?: string
          id?: string
          last_error?: string | null
          missing_since?: string | null
          payload?: Json
          quest_id?: string
          schedule_id?: string | null
          stage?: string
          started_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      clan_quest_state: {
        Row: {
          active_quest: Json
          chat_cursor_at: string | null
          clan_id: string
          donate_cursor_at: string | null
          id: string
          last_tick_at: string | null
          locked_at: string | null
          phase_start_time: string
          processed_quest_ids: Json
          status: string
          updated_at: string
          vote_timer_consumed: boolean
          vote_timer_key: string | null
          welcome_cursor_at: string | null
        }
        Insert: {
          active_quest?: Json
          chat_cursor_at?: string | null
          clan_id: string
          donate_cursor_at?: string | null
          id?: string
          last_tick_at?: string | null
          locked_at?: string | null
          phase_start_time?: string
          processed_quest_ids?: Json
          status?: string
          updated_at?: string
          vote_timer_consumed?: boolean
          vote_timer_key?: string | null
          welcome_cursor_at?: string | null
        }
        Update: {
          active_quest?: Json
          chat_cursor_at?: string | null
          clan_id?: string
          donate_cursor_at?: string | null
          id?: string
          last_tick_at?: string | null
          locked_at?: string | null
          phase_start_time?: string
          processed_quest_ids?: Json
          status?: string
          updated_at?: string
          vote_timer_consumed?: boolean
          vote_timer_key?: string | null
          welcome_cursor_at?: string | null
        }
        Relationships: []
      }
      clan_scheduled_quests: {
        Row: {
          auto_add_new_voters: boolean
          busy_notified_at: string | null
          claimed: boolean
          claimed_at: string | null
          clan_id: string
          created_at: string
          excluded_player_ids: Json
          id: string
          notified_busy: boolean
          players: Json
          quest_id: string
          quest_number: number | null
          rule_overrides: Json
          scheduled_time: string | null
          updated_at: string
        }
        Insert: {
          auto_add_new_voters?: boolean
          busy_notified_at?: string | null
          claimed?: boolean
          claimed_at?: string | null
          clan_id: string
          created_at?: string
          excluded_player_ids?: Json
          id?: string
          notified_busy?: boolean
          players?: Json
          quest_id: string
          quest_number?: number | null
          rule_overrides?: Json
          scheduled_time?: string | null
          updated_at?: string
        }
        Update: {
          auto_add_new_voters?: boolean
          busy_notified_at?: string | null
          claimed?: boolean
          claimed_at?: string | null
          clan_id?: string
          created_at?: string
          excluded_player_ids?: Json
          id?: string
          notified_busy?: boolean
          players?: Json
          quest_id?: string
          quest_number?: number | null
          rule_overrides?: Json
          scheduled_time?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      clan_verifications: {
        Row: {
          api_key: string | null
          challenge_key_hash: string | null
          clan_id: string
          clan_name: string | null
          created_at: string
          id: string
          leader_id: string | null
          leader_name: string | null
          updated_at: string
          user_id: string
          verification_code: string | null
          verification_expires_at: string | null
          verified: boolean
          verified_at: string | null
        }
        Insert: {
          api_key?: string | null
          challenge_key_hash?: string | null
          clan_id: string
          clan_name?: string | null
          created_at?: string
          id?: string
          leader_id?: string | null
          leader_name?: string | null
          updated_at?: string
          user_id: string
          verification_code?: string | null
          verification_expires_at?: string | null
          verified?: boolean
          verified_at?: string | null
        }
        Update: {
          api_key?: string | null
          challenge_key_hash?: string | null
          clan_id?: string
          clan_name?: string | null
          created_at?: string
          id?: string
          leader_id?: string | null
          leader_name?: string | null
          updated_at?: string
          user_id?: string
          verification_code?: string | null
          verification_expires_at?: string | null
          verified?: boolean
          verified_at?: string | null
        }
        Relationships: []
      }
      clan_xp_snapshots: {
        Row: {
          clan_id: string
          id: string
          player_id: string
          recorded_at: string
          username: string
          xp: number
          xp_month: number
          xp_week: number
        }
        Insert: {
          clan_id: string
          id?: string
          player_id: string
          recorded_at?: string
          username?: string
          xp?: number
          xp_month?: number
          xp_week?: number
        }
        Update: {
          clan_id?: string
          id?: string
          player_id?: string
          recorded_at?: string
          username?: string
          xp?: number
          xp_month?: number
          xp_week?: number
        }
        Relationships: []
      }
      custom_clan_bot_config: {
        Row: {
          clan_id: string
          clan_name: string
          enabled: boolean
          encrypted_key: string
          product: string
          revision: number
          updated_at: string
          updated_by: string
        }
        Insert: {
          clan_id: string
          clan_name: string
          enabled?: boolean
          encrypted_key: string
          product: string
          revision: number
          updated_at?: string
          updated_by: string
        }
        Update: {
          clan_id?: string
          clan_name?: string
          enabled?: boolean
          encrypted_key?: string
          product?: string
          revision?: number
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      custom_clan_bot_quota: {
        Row: {
          bucket: string
          requests: number
          window_start: string
        }
        Insert: {
          bucket: string
          requests: number
          window_start: string
        }
        Update: {
          bucket?: string
          requests?: number
          window_start?: string
        }
        Relationships: []
      }
      flair_charge_retries: {
        Row: {
          attempts: number
          clan_id: string
          created_at: string
          gem: number
          gold: number
          id: string
          last_error: string | null
          player_id: string
          player_name: string
          resolved: boolean
          resolved_at: string | null
          updated_at: string
        }
        Insert: {
          attempts?: number
          clan_id: string
          created_at?: string
          gem?: number
          gold?: number
          id?: string
          last_error?: string | null
          player_id: string
          player_name?: string
          resolved?: boolean
          resolved_at?: string | null
          updated_at?: string
        }
        Update: {
          attempts?: number
          clan_id?: string
          created_at?: string
          gem?: number
          gold?: number
          id?: string
          last_error?: string | null
          player_id?: string
          player_name?: string
          resolved?: boolean
          resolved_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      game_signals: {
        Row: {
          created_at: string
          game_code: string
          id: string
          message: string
          sender_name: string
          slot_number: number | null
        }
        Insert: {
          created_at?: string
          game_code: string
          id?: string
          message: string
          sender_name: string
          slot_number?: number | null
        }
        Update: {
          created_at?: string
          game_code?: string
          id?: string
          message?: string
          sender_name?: string
          slot_number?: number | null
        }
        Relationships: []
      }
      hesai_announcement_state: {
        Row: {
          announcement_id: string
          draft: Json | null
          draft_updated_at: string | null
          enabled: boolean
          singleton: boolean
          updated_by: string | null
          version_counter: number
        }
        Insert: {
          announcement_id: string
          draft?: Json | null
          draft_updated_at?: string | null
          enabled?: boolean
          singleton?: boolean
          updated_by?: string | null
          version_counter?: number
        }
        Update: {
          announcement_id?: string
          draft?: Json | null
          draft_updated_at?: string | null
          enabled?: boolean
          singleton?: boolean
          updated_by?: string | null
          version_counter?: number
        }
        Relationships: [
          {
            foreignKeyName: "hesai_announcement_state_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "system_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      hesai_announcement_versions: {
        Row: {
          announcement_id: string
          cancelled_at: string | null
          ends_at: string | null
          id: string
          legacy_updated_at: string | null
          payload: Json
          published_at: string
          published_by: string | null
          starts_at: string
          version: number
        }
        Insert: {
          announcement_id: string
          cancelled_at?: string | null
          ends_at?: string | null
          id?: string
          legacy_updated_at?: string | null
          payload: Json
          published_at?: string
          published_by?: string | null
          starts_at: string
          version: number
        }
        Update: {
          announcement_id?: string
          cancelled_at?: string | null
          ends_at?: string | null
          id?: string
          legacy_updated_at?: string | null
          payload?: Json
          published_at?: string
          published_by?: string | null
          starts_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "hesai_announcement_versions_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "system_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      hesai_bot_users: {
        Row: {
          created_at: string
          expires_at: string
          player_id: string
          status: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          player_id: string
          status?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          player_id?: string
          status?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      player_names: {
        Row: {
          id: string
          player_id: string
          recorded_at: string
          username: string
          username_lower: string | null
        }
        Insert: {
          id?: string
          player_id: string
          recorded_at?: string
          username: string
          username_lower?: string | null
        }
        Update: {
          id?: string
          player_id?: string
          recorded_at?: string
          username?: string
          username_lower?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "player_names_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          created_at: string
          id: string
          last_checked_at: string
          username: string
          username_lower: string | null
        }
        Insert: {
          created_at?: string
          id: string
          last_checked_at?: string
          username: string
          username_lower?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          last_checked_at?: string
          username?: string
          username_lower?: string | null
        }
        Relationships: []
      }
      profile_custom_colors: {
        Row: {
          accent_color: string
          player_id: string
          primary_color: string
          updated_at: string
        }
        Insert: {
          accent_color: string
          player_id: string
          primary_color: string
          updated_at?: string
        }
        Update: {
          accent_color?: string
          player_id?: string
          primary_color?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_custom_colors_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "profile_music_links"
            referencedColumns: ["player_id"]
          },
        ]
      }
      profile_music_challenges: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          last_attempt_at: string | null
          player_id: string
          user_id: string
        }
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          last_attempt_at?: string | null
          player_id: string
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          last_attempt_at?: string | null
          player_id?: string
          user_id?: string
        }
        Relationships: []
      }
      profile_music_links: {
        Row: {
          player_id: string
          user_id: string
          verified_at: string
        }
        Insert: {
          player_id: string
          user_id: string
          verified_at?: string
        }
        Update: {
          player_id?: string
          user_id?: string
          verified_at?: string
        }
        Relationships: []
      }
      profile_music_preview_limits: {
        Row: {
          attempts: number
          user_id: string
          window_start: string
        }
        Insert: {
          attempts?: number
          user_id: string
          window_start?: string
        }
        Update: {
          attempts?: number
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      profile_music_tracks: {
        Row: {
          player_id: string
          thumbnail_url: string | null
          title: string
          track_id: string
          updated_at: string
        }
        Insert: {
          player_id: string
          thumbnail_url?: string | null
          title: string
          track_id: string
          updated_at?: string
        }
        Update: {
          player_id?: string
          thumbnail_url?: string | null
          title?: string
          track_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_music_tracks_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: true
            referencedRelation: "profile_music_links"
            referencedColumns: ["player_id"]
          },
        ]
      }
      profile_verification_notices: {
        Row: {
          created_at: string
          id: string
          player_id: string
          read_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          player_id: string
          read_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          player_id?: string
          read_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      profile_visit_daily: {
        Row: {
          created_at: string
          player_id: string
          viewer_hash: string
          visit_day: string
        }
        Insert: {
          created_at?: string
          player_id: string
          viewer_hash: string
          visit_day: string
        }
        Update: {
          created_at?: string
          player_id?: string
          viewer_hash?: string
          visit_day?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          id: string
          updated_at: string
          username: string
        }
        Insert: {
          created_at?: string
          email: string
          id: string
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      search_abuse_events: {
        Row: {
          created_at: string
          event_type: string
          evidence: Json
          id: string
          subject_key: string
        }
        Insert: {
          created_at?: string
          event_type: string
          evidence: Json
          id?: string
          subject_key: string
        }
        Update: {
          created_at?: string
          event_type?: string
          evidence?: Json
          id?: string
          subject_key?: string
        }
        Relationships: []
      }
      search_abuse_subjects: {
        Row: {
          blocked_until: string | null
          deleted_at: string | null
          denied_count: number
          first_denied_at: string
          ip_address: string
          last_seen_at: string
          review_action: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          subject_key: string
          user_id: string | null
        }
        Insert: {
          blocked_until?: string | null
          deleted_at?: string | null
          denied_count?: number
          first_denied_at?: string
          ip_address: string
          last_seen_at?: string
          review_action?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          subject_key: string
          user_id?: string | null
        }
        Update: {
          blocked_until?: string | null
          deleted_at?: string | null
          denied_count?: number
          first_denied_at?: string
          ip_address?: string
          last_seen_at?: string
          review_action?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          subject_key?: string
          user_id?: string | null
        }
        Relationships: []
      }
      search_rate_limits: {
        Row: {
          bucket_key: string
          credits: number
          expires_at: string
          window_start: string
        }
        Insert: {
          bucket_key: string
          credits?: number
          expires_at: string
          window_start: string
        }
        Update: {
          bucket_key?: string
          credits?: number
          expires_at?: string
          window_start?: string
        }
        Relationships: []
      }
      support_conversations: {
        Row: {
          created_at: string
          guest_id: string | null
          has_unread_admin: boolean
          has_unread_user: boolean
          id: string
          last_message: string | null
          last_message_at: string
          sender_name: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          guest_id?: string | null
          has_unread_admin?: boolean
          has_unread_user?: boolean
          id?: string
          last_message?: string | null
          last_message_at?: string
          sender_name: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          guest_id?: string | null
          has_unread_admin?: boolean
          has_unread_user?: boolean
          id?: string
          last_message?: string | null
          last_message_at?: string
          sender_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      support_image_quotas: {
        Row: {
          conversation_id: string
          image_count: number
          window_start: string
        }
        Insert: {
          conversation_id: string
          image_count?: number
          window_start?: string
        }
        Update: {
          conversation_id?: string
          image_count?: number
          window_start?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          msg_type: Database["public"]["Enums"]["chat_msg_type"]
          reject_reason: string | null
          request_old_username: string | null
          request_player_id: string | null
          request_player_name: string | null
          request_reason: string | null
          request_status: Database["public"]["Enums"]["request_status"] | null
          resolved_at: string | null
          sender_name: string
          sender_role: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          msg_type?: Database["public"]["Enums"]["chat_msg_type"]
          reject_reason?: string | null
          request_old_username?: string | null
          request_player_id?: string | null
          request_player_name?: string | null
          request_reason?: string | null
          request_status?: Database["public"]["Enums"]["request_status"] | null
          resolved_at?: string | null
          sender_name: string
          sender_role: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          msg_type?: Database["public"]["Enums"]["chat_msg_type"]
          reject_reason?: string | null
          request_old_username?: string | null
          request_player_id?: string | null
          request_player_name?: string | null
          request_reason?: string | null
          request_status?: Database["public"]["Enums"]["request_status"] | null
          resolved_at?: string | null
          sender_name?: string
          sender_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      support_push_attempts: {
        Row: {
          delivery_id: string
          error_code: string | null
          finished_at: string | null
          http_status: number | null
          id: string
          receipt_expires_at: string | null
          receipt_received_at: string | null
          receipt_token_hash: string | null
          started_at: string
        }
        Insert: {
          delivery_id: string
          error_code?: string | null
          finished_at?: string | null
          http_status?: number | null
          id: string
          receipt_expires_at?: string | null
          receipt_received_at?: string | null
          receipt_token_hash?: string | null
          started_at?: string
        }
        Update: {
          delivery_id?: string
          error_code?: string | null
          finished_at?: string | null
          http_status?: number | null
          id?: string
          receipt_expires_at?: string | null
          receipt_received_at?: string | null
          receipt_token_hash?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_push_attempts_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "support_push_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      support_push_deliveries: {
        Row: {
          accepted_at: string | null
          attempt_id: string | null
          attempts: number
          created_at: string
          device_clicked_at: number | null
          device_displayed_at: number | null
          device_id: string
          device_received_at: number | null
          display_error: string | null
          endpoint: string
          error_code: string | null
          http_status: number | null
          id: string
          job_id: string | null
          kind: string
          lease_id: string | null
          lease_until: string | null
          next_attempt_at: string
          receipt_expires_at: string | null
          receipt_received_at: string | null
          receipt_token_hash: string | null
          started_at: string | null
          state: string
        }
        Insert: {
          accepted_at?: string | null
          attempt_id?: string | null
          attempts?: number
          created_at?: string
          device_clicked_at?: number | null
          device_displayed_at?: number | null
          device_id: string
          device_received_at?: number | null
          display_error?: string | null
          endpoint: string
          error_code?: string | null
          http_status?: number | null
          id?: string
          job_id?: string | null
          kind?: string
          lease_id?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          receipt_expires_at?: string | null
          receipt_received_at?: string | null
          receipt_token_hash?: string | null
          started_at?: string | null
          state?: string
        }
        Update: {
          accepted_at?: string | null
          attempt_id?: string | null
          attempts?: number
          created_at?: string
          device_clicked_at?: number | null
          device_displayed_at?: number | null
          device_id?: string
          device_received_at?: number | null
          display_error?: string | null
          endpoint?: string
          error_code?: string | null
          http_status?: number | null
          id?: string
          job_id?: string | null
          kind?: string
          lease_id?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          receipt_expires_at?: string | null
          receipt_received_at?: string | null
          receipt_token_hash?: string | null
          started_at?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_push_deliveries_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "support_push_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      support_push_jobs: {
        Row: {
          conversation_id: string
          created_at: string
          expanded_at: string | null
          id: string
          sender_role: string
          sender_user_id: string | null
        }
        Insert: {
          conversation_id: string
          created_at?: string
          expanded_at?: string | null
          id: string
          sender_role: string
          sender_user_id?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          expanded_at?: string | null
          id?: string
          sender_role?: string
          sender_user_id?: string | null
        }
        Relationships: []
      }
      support_push_queue_settings: {
        Row: {
          enabled: boolean
          id: boolean
        }
        Insert: {
          enabled?: boolean
          id?: boolean
        }
        Update: {
          enabled?: boolean
          id?: boolean
        }
        Relationships: []
      }
      support_push_subscriptions: {
        Row: {
          auth_secret: string
          conversation_id: string | null
          device_id: string
          endpoint: string
          guest_id: string | null
          is_admin: boolean
          last_push_attempt_at: string | null
          last_push_attempt_id: string | null
          last_push_error_code: string | null
          last_push_finished_at: string | null
          last_push_http_status: number | null
          last_push_message_id: string | null
          origin: string | null
          p256dh: string | null
          protocol_version: number
          updated_at: string
          user_id: string | null
          worker_version: string | null
        }
        Insert: {
          auth_secret: string
          conversation_id?: string | null
          device_id?: string
          endpoint: string
          guest_id?: string | null
          is_admin?: boolean
          last_push_attempt_at?: string | null
          last_push_attempt_id?: string | null
          last_push_error_code?: string | null
          last_push_finished_at?: string | null
          last_push_http_status?: number | null
          last_push_message_id?: string | null
          origin?: string | null
          p256dh?: string | null
          protocol_version?: number
          updated_at?: string
          user_id?: string | null
          worker_version?: string | null
        }
        Update: {
          auth_secret?: string
          conversation_id?: string | null
          device_id?: string
          endpoint?: string
          guest_id?: string | null
          is_admin?: boolean
          last_push_attempt_at?: string | null
          last_push_attempt_id?: string | null
          last_push_error_code?: string | null
          last_push_finished_at?: string | null
          last_push_http_status?: number | null
          last_push_message_id?: string | null
          origin?: string | null
          p256dh?: string | null
          protocol_version?: number
          updated_at?: string
          user_id?: string | null
          worker_version?: string | null
        }
        Relationships: []
      }
      support_stickers: {
        Row: {
          bytes: number
          created_at: string
          height: number
          id: string
          name: string
          path: string
          width: number
        }
        Insert: {
          bytes: number
          created_at?: string
          height: number
          id?: string
          name: string
          path: string
          width: number
        }
        Update: {
          bytes?: number
          created_at?: string
          height?: number
          id?: string
          name?: string
          path?: string
          width?: number
        }
        Relationships: []
      }
      sync_cron_state: {
        Row: {
          api_keys: Json | null
          cron_enabled: boolean
          id: string
          is_manual_syncing: boolean
          last_cron_at: string | null
          last_cron_duration_ms: number | null
          last_cron_message: string | null
          last_cron_stats: Json | null
          last_cron_status: string | null
          manual_sync_started_at: string | null
          updated_at: string
        }
        Insert: {
          api_keys?: Json | null
          cron_enabled?: boolean
          id?: string
          is_manual_syncing?: boolean
          last_cron_at?: string | null
          last_cron_duration_ms?: number | null
          last_cron_message?: string | null
          last_cron_stats?: Json | null
          last_cron_status?: string | null
          manual_sync_started_at?: string | null
          updated_at?: string
        }
        Update: {
          api_keys?: Json | null
          cron_enabled?: boolean
          id?: string
          is_manual_syncing?: boolean
          last_cron_at?: string | null
          last_cron_duration_ms?: number | null
          last_cron_message?: string | null
          last_cron_stats?: Json | null
          last_cron_status?: string | null
          manual_sync_started_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      system_announcements: {
        Row: {
          content: string
          created_at: string
          id: string
          is_active: boolean
          show_dismiss_button: boolean
          title: string
          type: string
          updated_at: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_active?: boolean
          show_dismiss_button?: boolean
          title: string
          type?: string
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_active?: boolean
          show_dismiss_button?: boolean
          title?: string
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_support_push_receipt: {
        Args: {
          p_clicked_at: number
          p_delivery_id: string
          p_displayed_at: number
          p_error: string
          p_received_at: number
          p_token_hash: string
        }
        Returns: boolean
      }
      acquire_clan_execution_lease: {
        Args: { p_clan_id: string; p_token: string }
        Returns: boolean
      }
      active_announcement_version: { Args: never; Returns: Json }
      active_hesai_announcement_version: { Args: never; Returns: Json }
      announcement_workspace: { Args: never; Returns: Json }
      autoskip_challenge: {
        Args: {
          p_api_key?: string
          p_clan: string
          p_code: string
          p_confirm?: boolean
          p_hash: string
          p_leader: string
          p_leader_name?: string
          p_name?: string
          p_user: string
        }
        Returns: boolean
      }
      autoskip_remove_key: { Args: { p_user: string }; Returns: boolean }
      claim_support_push: {
        Args: { p_message_id?: string }
        Returns: {
          accepted_at: string | null
          attempt_id: string | null
          attempts: number
          created_at: string
          device_clicked_at: number | null
          device_displayed_at: number | null
          device_id: string
          device_received_at: number | null
          display_error: string | null
          endpoint: string
          error_code: string | null
          http_status: number | null
          id: string
          job_id: string | null
          kind: string
          lease_id: string | null
          lease_until: string | null
          next_attempt_at: string
          receipt_expires_at: string | null
          receipt_received_at: string | null
          receipt_token_hash: string | null
          started_at: string | null
          state: string
        }[]
        SetofOptions: {
          from: "*"
          to: "support_push_deliveries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      cleanup_support_push_queue: { Args: never; Returns: undefined }
      configure_support_push_worker: {
        Args: { p_active?: boolean; p_secret: string }
        Returns: undefined
      }
      consume_custom_clan_bot_quota: {
        Args: { bucket_key: string; bucket_limit: number }
        Returns: boolean
      }
      consume_search_budget: {
        Args: {
          p_evidence: Json
          p_ip_key: string
          p_user_id: string
          p_user_key: string
          p_weight: number
        }
        Returns: Json
      }
      consume_support_image_quota: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      get_search_abuse_report: {
        Args: { p_subject_key?: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hesai_announcement_workspace: { Args: never; Returns: Json }
      manage_announcement: {
        Args: {
          p_actor: string
          p_enabled?: boolean
          p_ends?: string
          p_expected?: string
          p_operation: string
          p_payload: Json
          p_starts?: string
          p_version?: string
        }
        Returns: undefined
      }
      manage_hesai_announcement: {
        Args: {
          p_actor: string
          p_enabled?: boolean
          p_ends?: string
          p_expected?: string
          p_operation: string
          p_payload: Json
          p_starts?: string
          p_version?: string
        }
        Returns: undefined
      }
      profile_color_command: {
        Args: {
          p_action: string
          p_payload?: Json
          p_player: string
          p_user: string
        }
        Returns: Json
      }
      profile_music_command: {
        Args: {
          p_action: string
          p_payload?: Json
          p_player: string
          p_user: string
        }
        Returns: Json
      }
      profile_visit_rankings: { Args: { p_limit?: number }; Returns: Json }
      profile_visit_summary: { Args: { p_player: string }; Returns: Json }
      record_profile_visit: {
        Args: { p_day: string; p_hash: string; p_player: string }
        Returns: Json
      }
      release_clan_execution_lease: {
        Args: { p_clan_id: string; p_token: string }
        Returns: undefined
      }
      renew_clan_execution_lease: {
        Args: { p_clan_id: string; p_token: string }
        Returns: boolean
      }
      review_search_abuse: {
        Args: {
          p_action: string
          p_admin_id: string
          p_all?: boolean
          p_reason: string
          p_subject_keys: string[]
        }
        Returns: number
      }
      save_support_push_device: {
        Args: {
          p_auth_secret: string
          p_conversation_id: string
          p_endpoint: string
          p_guest_id: string
          p_is_admin: boolean
          p_user_id: string
        }
        Returns: undefined
      }
      save_support_push_device_v2: {
        Args: {
          p_auth_secret: string
          p_conversation_id: string
          p_endpoint: string
          p_guest_id: string
          p_is_admin: boolean
          p_origin: string
          p_p256dh: string
          p_user_id: string
          p_worker_version: string
        }
        Returns: undefined
      }
      set_search_abuse_block: {
        Args: {
          p_admin_id: string
          p_minutes: number
          p_reason: string
          p_subject_key: string
        }
        Returns: boolean
      }
      support_push_eligible: {
        Args: {
          j: Database["public"]["Tables"]["support_push_jobs"]["Row"]
          s: Database["public"]["Tables"]["support_push_subscriptions"]["Row"]
        }
        Returns: boolean
      }
      support_push_json: { Args: { value: string }; Returns: Json }
      support_push_sender_name: {
        Args: { p_message_id: string }
        Returns: string
      }
    }
    Enums: {
      app_role: "user" | "admin"
      chat_msg_type: "text" | "delete_request" | "system"
      request_status: "pending" | "approved" | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["user", "admin"],
      chat_msg_type: ["text", "delete_request", "system"],
      request_status: ["pending", "approved", "rejected"],
    },
  },
} as const
