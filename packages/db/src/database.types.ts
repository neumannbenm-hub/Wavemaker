export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string;
          actor_person_id: string | null;
          actor_role: string;
          actor_user_id: string | null;
          after: Json | null;
          agent_run_id: string | null;
          before: Json | null;
          id: string;
          is_sample: boolean;
          occurred_at: string;
          record_id: string | null;
          table_name: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_person_id?: string | null;
          actor_role?: string;
          actor_user_id?: string | null;
          after?: Json | null;
          agent_run_id?: string | null;
          before?: Json | null;
          id?: string;
          is_sample?: boolean;
          occurred_at?: string;
          record_id?: string | null;
          table_name: string;
        };
        Update: {
          action?: string;
          actor_person_id?: string | null;
          actor_role?: string;
          actor_user_id?: string | null;
          after?: Json | null;
          agent_run_id?: string | null;
          before?: Json | null;
          id?: string;
          is_sample?: boolean;
          occurred_at?: string;
          record_id?: string | null;
          table_name?: string;
        };
        Relationships: [];
      };
      feature_flags: {
        Row: {
          created_at: string;
          description: string;
          enabled: boolean;
          id: string;
          is_sample: boolean;
          key: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          enabled?: boolean;
          id?: string;
          is_sample?: boolean;
          key: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          enabled?: boolean;
          id?: string;
          is_sample?: boolean;
          key?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      integration_connections: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          credential_id: string | null;
          health_status: string;
          id: string;
          is_sample: boolean;
          last_error: string | null;
          last_success_at: string | null;
          mcp_server_url: string | null;
          mode: Database["public"]["Enums"]["connection_mode"];
          scope_label: string;
          scope_property_id: string | null;
          sync_schedule: string | null;
          system: Database["public"]["Enums"]["integration_system"];
          updated_at: string;
          writes_enabled: boolean;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          credential_id?: string | null;
          health_status?: string;
          id?: string;
          is_sample?: boolean;
          last_error?: string | null;
          last_success_at?: string | null;
          mcp_server_url?: string | null;
          mode?: Database["public"]["Enums"]["connection_mode"];
          scope_label?: string;
          scope_property_id?: string | null;
          sync_schedule?: string | null;
          system: Database["public"]["Enums"]["integration_system"];
          updated_at?: string;
          writes_enabled?: boolean;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          credential_id?: string | null;
          health_status?: string;
          id?: string;
          is_sample?: boolean;
          last_error?: string | null;
          last_success_at?: string | null;
          mcp_server_url?: string | null;
          mode?: Database["public"]["Enums"]["connection_mode"];
          scope_label?: string;
          scope_property_id?: string | null;
          sync_schedule?: string | null;
          system?: Database["public"]["Enums"]["integration_system"];
          updated_at?: string;
          writes_enabled?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "integration_connections_credential_id_fkey";
            columns: ["credential_id"];
            isOneToOne: false;
            referencedRelation: "integration_credentials";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "integration_connections_scope_property_id_fkey";
            columns: ["scope_property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      integration_credentials: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          kind: string;
          label: string;
          rotated_at: string | null;
          saved_by: string | null;
          system: Database["public"]["Enums"]["integration_system"];
          updated_at: string;
          vault_secret_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind: string;
          label?: string;
          rotated_at?: string | null;
          saved_by?: string | null;
          system: Database["public"]["Enums"]["integration_system"];
          updated_at?: string;
          vault_secret_id: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          label?: string;
          rotated_at?: string | null;
          saved_by?: string | null;
          system?: Database["public"]["Enums"]["integration_system"];
          updated_at?: string;
          vault_secret_id?: string;
        };
        Relationships: [];
      };
      memberships: {
        Row: {
          all_properties: boolean;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          person_id: string;
          property_group_id: string | null;
          property_id: string | null;
          role: Database["public"]["Enums"]["app_role"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          all_properties?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id: string;
          property_group_id?: string | null;
          property_id?: string | null;
          role: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Update: {
          all_properties?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string;
          property_group_id?: string | null;
          property_id?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "memberships_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "memberships_property_group_id_fkey";
            columns: ["property_group_id"];
            isOneToOne: false;
            referencedRelation: "property_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "memberships_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      people: {
        Row: {
          active: boolean;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          email: string | null;
          employment_type: string | null;
          full_name: string;
          home_base: string | null;
          id: string;
          is_sample: boolean;
          kind: string;
          phone: string | null;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          email?: string | null;
          employment_type?: string | null;
          full_name: string;
          home_base?: string | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          phone?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          email?: string | null;
          employment_type?: string | null;
          full_name?: string;
          home_base?: string | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          phone?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          address: string | null;
          archived_at: string | null;
          archived_by: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at: string;
          default_checkin_time: string | null;
          default_checkout_time: string | null;
          group_id: string | null;
          id: string;
          is_sample: boolean;
          latitude: number | null;
          longitude: number | null;
          name: string;
          notes: string | null;
          pms_property_id: string | null;
          pms_system: Database["public"]["Enums"]["pms_system"] | null;
          status: string;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          default_checkin_time?: string | null;
          default_checkout_time?: string | null;
          group_id?: string | null;
          id?: string;
          is_sample?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          name: string;
          notes?: string | null;
          pms_property_id?: string | null;
          pms_system?: Database["public"]["Enums"]["pms_system"] | null;
          status?: string;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          business_unit?: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          default_checkin_time?: string | null;
          default_checkout_time?: string | null;
          group_id?: string | null;
          id?: string;
          is_sample?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          name?: string;
          notes?: string | null;
          pms_property_id?: string | null;
          pms_system?: Database["public"]["Enums"]["pms_system"] | null;
          status?: string;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "properties_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "property_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      property_access_info: {
        Row: {
          cleaner_closet_code: string | null;
          cleaner_closet_location: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          property_id: string;
          updated_at: string;
          wifi_network: string | null;
          wifi_password: string | null;
        };
        ComputedFields: never;
        Insert: {
          cleaner_closet_code?: string | null;
          cleaner_closet_location?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          property_id: string;
          updated_at?: string;
          wifi_network?: string | null;
          wifi_password?: string | null;
        };
        Update: {
          cleaner_closet_code?: string | null;
          cleaner_closet_location?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          property_id?: string;
          updated_at?: string;
          wifi_network?: string | null;
          wifi_password?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "property_access_info_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: true;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      property_groups: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at: string;
          id: string;
          is_sample: boolean;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          business_unit?: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      settings: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          is_sample: boolean;
          key: string;
          updated_at: string;
          value: NonNullable<Json>;
          visible_to_all: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          is_sample?: boolean;
          key: string;
          updated_at?: string;
          value: NonNullable<Json>;
          visible_to_all?: boolean;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          is_sample?: boolean;
          key?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
          visible_to_all?: boolean;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
          allow_urgent_during_quiet_hours: boolean;
          created_at: string;
          daily_digest: boolean;
          id: string;
          is_sample: boolean;
          language: string;
          person_id: string;
          quiet_hours_end: string | null;
          quiet_hours_start: string | null;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          allow_urgent_during_quiet_hours?: boolean;
          created_at?: string;
          daily_digest?: boolean;
          id?: string;
          is_sample?: boolean;
          language?: string;
          person_id: string;
          quiet_hours_end?: string | null;
          quiet_hours_start?: string | null;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          allow_urgent_during_quiet_hours?: boolean;
          created_at?: string;
          daily_digest?: boolean;
          id?: string;
          is_sample?: boolean;
          language?: string;
          person_id?: string;
          quiet_hours_end?: string | null;
          quiet_hours_start?: string | null;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_preferences_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: true;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      my_access: { Args: Record<PropertyKey, never>; Returns: Json };
      save_integration_credential: {
        Args: {
          p_connection_id: string;
          p_kind: string;
          p_label?: string;
          p_secret: string;
        };
        Returns: string;
      };
      set_my_language: { Args: { p_language: string }; Returns: undefined };
    };
    Enums: {
      app_role:
        | "owner"
        | "gm"
        | "hk_lead"
        | "cleaner"
        | "maintenance"
        | "contractor"
        | "hotel_staff";
      business_unit: "rental" | "hotel";
      connection_mode: "stub" | "api" | "mcp" | "browser";
      integration_system:
        | "ownerrez"
        | "cloudbeds"
        | "mews"
        | "turno"
        | "gmail"
        | "notion"
        | "waivo"
        | "indeed"
        | "payroll";
      pms_system: "ownerrez" | "cloudbeds" | "mews";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        "owner",
        "gm",
        "hk_lead",
        "cleaner",
        "maintenance",
        "contractor",
        "hotel_staff",
      ],
      business_unit: ["rental", "hotel"],
      connection_mode: ["stub", "api", "mcp", "browser"],
      integration_system: [
        "ownerrez",
        "cloudbeds",
        "mews",
        "turno",
        "gmail",
        "notion",
        "waivo",
        "indeed",
        "payroll",
      ],
      pms_system: ["ownerrez", "cloudbeds", "mews"],
    },
  },
} as const;
