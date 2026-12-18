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
      access_code_reveals: {
        Row: {
          agent_run_id: string | null;
          code_id: string;
          created_at: string;
          id: string;
          is_sample: boolean;
          person_id: string | null;
          property_id: string;
          revealed_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          agent_run_id?: string | null;
          code_id: string;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          property_id: string;
          revealed_at?: string;
          updated_at?: string;
        };
        Update: {
          agent_run_id?: string | null;
          code_id?: string;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          property_id?: string;
          revealed_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "access_code_reveals_code_id_fkey";
            columns: ["code_id"];
            isOneToOne: false;
            referencedRelation: "property_access_codes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "access_code_reveals_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "access_code_reveals_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      assets: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          installed_on: string | null;
          is_sample: boolean;
          kind: string;
          location: string;
          make: string | null;
          model: string | null;
          name: string;
          notes: string;
          property_id: string;
          serial_number: string | null;
          status: string;
          unit_id: string | null;
          updated_at: string;
          vendor_id: string | null;
          warranty_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          installed_on?: string | null;
          is_sample?: boolean;
          kind?: string;
          location?: string;
          make?: string | null;
          model?: string | null;
          name: string;
          notes?: string;
          property_id: string;
          serial_number?: string | null;
          status?: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_id?: string | null;
          warranty_until?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          installed_on?: string | null;
          is_sample?: boolean;
          kind?: string;
          location?: string;
          make?: string | null;
          model?: string | null;
          name?: string;
          notes?: string;
          property_id?: string;
          serial_number?: string | null;
          status?: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_id?: string | null;
          warranty_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "assets_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assets_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assets_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      attachments: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          bucket: string;
          content_type: string;
          created_at: string;
          entity_id: string;
          entity_type: string;
          id: string;
          is_sample: boolean;
          path: string;
          property_id: string;
          size_bytes: number;
          updated_at: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          bucket?: string;
          content_type: string;
          created_at?: string;
          entity_id: string;
          entity_type: string;
          id?: string;
          is_sample?: boolean;
          path: string;
          property_id: string;
          size_bytes: number;
          updated_at?: string;
          uploaded_by?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          bucket?: string;
          content_type?: string;
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          id?: string;
          is_sample?: boolean;
          path?: string;
          property_id?: string;
          size_bytes?: number;
          updated_at?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "attachments_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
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
      availability_rules: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          effective_from: string | null;
          effective_to: string | null;
          end_time: string;
          id: string;
          is_sample: boolean;
          person_id: string;
          start_time: string;
          updated_at: string;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          effective_from?: string | null;
          effective_to?: string | null;
          end_time: string;
          id?: string;
          is_sample?: boolean;
          person_id: string;
          start_time: string;
          updated_at?: string;
          weekday: number;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          effective_from?: string | null;
          effective_to?: string | null;
          end_time?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string;
          start_time?: string;
          updated_at?: string;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: "availability_rules_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      bill_rates: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          category_id: string;
          created_at: string;
          hourly_rate: number;
          id: string;
          is_sample: boolean;
          property_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          category_id: string;
          created_at?: string;
          hourly_rate: number;
          id?: string;
          is_sample?: boolean;
          property_id?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          category_id?: string;
          created_at?: string;
          hourly_rate?: number;
          id?: string;
          is_sample?: boolean;
          property_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bill_rates_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bill_rates_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_run_items: {
        Row: {
          checked: boolean;
          created_at: string;
          id: string;
          is_sample: boolean;
          note: string;
          run_id: string;
          template_item_id: string;
          updated_at: string;
          value: string | null;
        };
        ComputedFields: never;
        Insert: {
          checked?: boolean;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          note?: string;
          run_id: string;
          template_item_id: string;
          updated_at?: string;
          value?: string | null;
        };
        Update: {
          checked?: boolean;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          note?: string;
          run_id?: string;
          template_item_id?: string;
          updated_at?: string;
          value?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_run_items_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "checklist_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checklist_run_items_template_item_id_fkey";
            columns: ["template_item_id"];
            isOneToOne: false;
            referencedRelation: "checklist_template_items";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_runs: {
        Row: {
          completed_at: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          job_id: string;
          person_id: string | null;
          started_at: string;
          template_id: string;
          template_version: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id: string;
          person_id?: string | null;
          started_at?: string;
          template_id: string;
          template_version: number;
          updated_at?: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id?: string;
          person_id?: string | null;
          started_at?: string;
          template_id?: string;
          template_version?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_runs_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checklist_runs_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "checklist_runs_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "checklist_templates";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_template_items: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          critical: boolean;
          id: string;
          is_sample: boolean;
          item_type: string;
          label: string;
          label_i18n: NonNullable<Json>;
          on_fail: string;
          position: number;
          reference_path: string | null;
          requires_photo: boolean;
          section: string;
          section_i18n: NonNullable<Json>;
          template_id: string;
          updated_at: string;
          weight: number;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          critical?: boolean;
          id?: string;
          is_sample?: boolean;
          item_type?: string;
          label: string;
          label_i18n?: NonNullable<Json>;
          on_fail?: string;
          position: number;
          reference_path?: string | null;
          requires_photo?: boolean;
          section?: string;
          section_i18n?: NonNullable<Json>;
          template_id: string;
          updated_at?: string;
          weight?: number;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          critical?: boolean;
          id?: string;
          is_sample?: boolean;
          item_type?: string;
          label?: string;
          label_i18n?: NonNullable<Json>;
          on_fail?: string;
          position?: number;
          reference_path?: string | null;
          requires_photo?: boolean;
          section?: string;
          section_i18n?: NonNullable<Json>;
          template_id?: string;
          updated_at?: string;
          weight?: number;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_template_items_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "checklist_templates";
            referencedColumns: ["id"];
          },
        ];
      };
      checklist_templates: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          job_kind: string;
          name: string;
          property_id: string | null;
          room_type: string | null;
          task_type: string | null;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_kind: string;
          name: string;
          property_id?: string | null;
          room_type?: string | null;
          task_type?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_kind?: string;
          name?: string;
          property_id?: string | null;
          room_type?: string | null;
          task_type?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_templates_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      claim_evidence: {
        Row: {
          added_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          attachment_id: string | null;
          claim_id: string;
          created_at: string;
          id: string;
          is_sample: boolean;
          kind: string;
          note: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          added_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_id?: string | null;
          claim_id: string;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          note?: string;
          updated_at?: string;
        };
        Update: {
          added_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          attachment_id?: string | null;
          claim_id?: string;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          note?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "claim_evidence_attachment_id_fkey";
            columns: ["attachment_id"];
            isOneToOne: false;
            referencedRelation: "attachments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claim_evidence_claim_id_fkey";
            columns: ["claim_id"];
            isOneToOne: false;
            referencedRelation: "claims";
            referencedColumns: ["id"];
          },
        ];
      };
      claims: {
        Row: {
          amount: number;
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          checkout_date: string | null;
          created_at: string;
          created_by: string | null;
          deadline_on: string | null;
          description: string;
          external_ref: string | null;
          filed_at: string | null;
          filed_by: string | null;
          id: string;
          incident_date: string | null;
          is_sample: boolean;
          job_id: string | null;
          outcome_amount: number | null;
          platform: string;
          property_id: string;
          reservation_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount?: number;
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          checkout_date?: string | null;
          created_at?: string;
          created_by?: string | null;
          deadline_on?: string | null;
          description?: string;
          external_ref?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          id?: string;
          incident_date?: string | null;
          is_sample?: boolean;
          job_id?: string | null;
          outcome_amount?: number | null;
          platform: string;
          property_id: string;
          reservation_id?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          checkout_date?: string | null;
          created_at?: string;
          created_by?: string | null;
          deadline_on?: string | null;
          description?: string;
          external_ref?: string | null;
          filed_at?: string | null;
          filed_by?: string | null;
          id?: string;
          incident_date?: string | null;
          is_sample?: boolean;
          job_id?: string | null;
          outcome_amount?: number | null;
          platform?: string;
          property_id?: string;
          reservation_id?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "claims_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claims_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claims_filed_by_fkey";
            columns: ["filed_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claims_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claims_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "claims_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      coverage_days: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          available_minutes: number;
          by_property: NonNullable<Json>;
          capacity_minutes: number;
          computed_at: string;
          created_at: string;
          day: string;
          decision_id: string | null;
          demand_minutes: number;
          gap_minutes: number;
          id: string;
          is_gap: boolean;
          is_sample: boolean;
          property_group_id: string;
          skills: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          available_minutes: number;
          by_property?: NonNullable<Json>;
          capacity_minutes: number;
          computed_at?: string;
          created_at?: string;
          day: string;
          decision_id?: string | null;
          demand_minutes: number;
          gap_minutes: number;
          id?: string;
          is_gap?: boolean;
          is_sample?: boolean;
          property_group_id: string;
          skills?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          available_minutes?: number;
          by_property?: NonNullable<Json>;
          capacity_minutes?: number;
          computed_at?: string;
          created_at?: string;
          day?: string;
          decision_id?: string | null;
          demand_minutes?: number;
          gap_minutes?: number;
          id?: string;
          is_gap?: boolean;
          is_sample?: boolean;
          property_group_id?: string;
          skills?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "coverage_days_decision_id_fkey";
            columns: ["decision_id"];
            isOneToOne: false;
            referencedRelation: "decisions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coverage_days_property_group_id_fkey";
            columns: ["property_group_id"];
            isOneToOne: false;
            referencedRelation: "property_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      dead_letters: {
        Row: {
          attempts: number;
          connection_id: string | null;
          created_at: string;
          error: string;
          id: string;
          is_sample: boolean;
          payload: NonNullable<Json>;
          resolved_at: string | null;
          system: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          connection_id?: string | null;
          created_at?: string;
          error: string;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          resolved_at?: string | null;
          system: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          connection_id?: string | null;
          created_at?: string;
          error?: string;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          resolved_at?: string | null;
          system?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dead_letters_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "integration_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      decision_events: {
        Row: {
          actor_person: string | null;
          created_at: string;
          decision_id: string;
          detail: NonNullable<Json>;
          event: string;
          id: string;
          is_sample: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          actor_person?: string | null;
          created_at?: string;
          decision_id: string;
          detail?: NonNullable<Json>;
          event: string;
          id?: string;
          is_sample?: boolean;
          updated_at?: string;
        };
        Update: {
          actor_person?: string | null;
          created_at?: string;
          decision_id?: string;
          detail?: NonNullable<Json>;
          event?: string;
          id?: string;
          is_sample?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "decision_events_decision_id_fkey";
            columns: ["decision_id"];
            isOneToOne: false;
            referencedRelation: "decisions";
            referencedColumns: ["id"];
          },
        ];
      };
      decisions: {
        Row: {
          agent_run_id: string | null;
          answer: Json | null;
          answered_at: string | null;
          answered_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          assigned_person: string | null;
          assigned_role: Database["public"]["Enums"]["app_role"] | null;
          context: string;
          created_at: string;
          dedupe_key: string | null;
          due_at: string | null;
          escalated_at: string | null;
          escalation_level: number;
          execution_result: Json | null;
          home_entity_id: string | null;
          home_entity_type: string;
          id: string;
          is_sample: boolean;
          kind: string;
          linked: NonNullable<Json>;
          options: NonNullable<Json>;
          property_id: string | null;
          recommendation: string;
          reminder_sent_at: string | null;
          requested_by_agent: string | null;
          requested_by_person: string | null;
          status: string;
          title: string;
          updated_at: string;
          urgency: string;
        };
        ComputedFields: never;
        Insert: {
          agent_run_id?: string | null;
          answer?: Json | null;
          answered_at?: string | null;
          answered_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          assigned_person?: string | null;
          assigned_role?: Database["public"]["Enums"]["app_role"] | null;
          context?: string;
          created_at?: string;
          dedupe_key?: string | null;
          due_at?: string | null;
          escalated_at?: string | null;
          escalation_level?: number;
          execution_result?: Json | null;
          home_entity_id?: string | null;
          home_entity_type: string;
          id?: string;
          is_sample?: boolean;
          kind: string;
          linked?: NonNullable<Json>;
          options?: NonNullable<Json>;
          property_id?: string | null;
          recommendation?: string;
          reminder_sent_at?: string | null;
          requested_by_agent?: string | null;
          requested_by_person?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
          urgency?: string;
        };
        Update: {
          agent_run_id?: string | null;
          answer?: Json | null;
          answered_at?: string | null;
          answered_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          assigned_person?: string | null;
          assigned_role?: Database["public"]["Enums"]["app_role"] | null;
          context?: string;
          created_at?: string;
          dedupe_key?: string | null;
          due_at?: string | null;
          escalated_at?: string | null;
          escalation_level?: number;
          execution_result?: Json | null;
          home_entity_id?: string | null;
          home_entity_type?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          linked?: NonNullable<Json>;
          options?: NonNullable<Json>;
          property_id?: string | null;
          recommendation?: string;
          reminder_sent_at?: string | null;
          requested_by_agent?: string | null;
          requested_by_person?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
          urgency?: string;
        };
        Relationships: [
          {
            foreignKeyName: "decisions_answered_by_fkey";
            columns: ["answered_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "decisions_assigned_person_fkey";
            columns: ["assigned_person"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "decisions_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "decisions_requested_by_person_fkey";
            columns: ["requested_by_person"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      delegation_rules: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          decision_kind: string;
          id: string;
          is_sample: boolean;
          property_group_id: string | null;
          property_id: string | null;
          role: Database["public"]["Enums"]["app_role"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decision_kind: string;
          id?: string;
          is_sample?: boolean;
          property_group_id?: string | null;
          property_id?: string | null;
          role: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decision_kind?: string;
          id?: string;
          is_sample?: boolean;
          property_group_id?: string | null;
          property_id?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delegation_rules_property_group_id_fkey";
            columns: ["property_group_id"];
            isOneToOne: false;
            referencedRelation: "property_groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "delegation_rules_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      external_refs: {
        Row: {
          created_at: string;
          entity_id: string;
          entity_type: string;
          external_id: string;
          id: string;
          is_sample: boolean;
          last_synced_at: string;
          system: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entity_id: string;
          entity_type: string;
          external_id: string;
          id?: string;
          is_sample?: boolean;
          last_synced_at?: string;
          system: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          external_id?: string;
          id?: string;
          is_sample?: boolean;
          last_synced_at?: string;
          system?: string;
          updated_at?: string;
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
      field_sync_ops: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          job_id: string | null;
          message: string;
          ok: boolean;
          op_id: string;
          op_type: string;
          person_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          message?: string;
          ok: boolean;
          op_id: string;
          op_type: string;
          person_id: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          message?: string;
          ok?: boolean;
          op_id?: string;
          op_type?: string;
          person_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "field_sync_ops_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      guest_request_types: {
        Row: {
          active: boolean;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          due_minutes: number;
          id: string;
          is_sample: boolean;
          name: string;
          name_i18n: NonNullable<Json>;
          property_id: string | null;
          routes_to: string;
          sort: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          due_minutes: number;
          id?: string;
          is_sample?: boolean;
          name: string;
          name_i18n?: NonNullable<Json>;
          property_id?: string | null;
          routes_to: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          due_minutes?: number;
          id?: string;
          is_sample?: boolean;
          name?: string;
          name_i18n?: NonNullable<Json>;
          property_id?: string | null;
          routes_to?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guest_request_types_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      guest_requests: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          assignee_person_id: string | null;
          created_at: string;
          created_by: string | null;
          details: string;
          done_at: string | null;
          done_by: string | null;
          due_at: string;
          id: string;
          is_sample: boolean;
          priority: string;
          property_id: string;
          routes_to: string;
          source: string;
          started_at: string | null;
          status: string;
          type_id: string;
          unit_id: string;
          updated_at: string;
          work_order_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          assignee_person_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          details?: string;
          done_at?: string | null;
          done_by?: string | null;
          due_at: string;
          id?: string;
          is_sample?: boolean;
          priority?: string;
          property_id: string;
          routes_to: string;
          source?: string;
          started_at?: string | null;
          status?: string;
          type_id: string;
          unit_id: string;
          updated_at?: string;
          work_order_id?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          assignee_person_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          details?: string;
          done_at?: string | null;
          done_by?: string | null;
          due_at?: string;
          id?: string;
          is_sample?: boolean;
          priority?: string;
          property_id?: string;
          routes_to?: string;
          source?: string;
          started_at?: string | null;
          status?: string;
          type_id?: string;
          unit_id?: string;
          updated_at?: string;
          work_order_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "guest_requests_assignee_person_id_fkey";
            columns: ["assignee_person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_done_by_fkey";
            columns: ["done_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_type_id_fkey";
            columns: ["type_id"];
            isOneToOne: false;
            referencedRelation: "guest_request_types";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "guest_requests_work_order_id_fkey";
            columns: ["work_order_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["id"];
          },
        ];
      };
      hiring_needs: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          gap_days: number;
          id: string;
          is_sample: boolean;
          property_group_id: string;
          reason: string;
          short_minutes: number;
          skill: string;
          source: string;
          status: string;
          updated_at: string;
          window_end: string | null;
          window_start: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          gap_days?: number;
          id?: string;
          is_sample?: boolean;
          property_group_id: string;
          reason?: string;
          short_minutes?: number;
          skill?: string;
          source?: string;
          status?: string;
          updated_at?: string;
          window_end?: string | null;
          window_start?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          gap_days?: number;
          id?: string;
          is_sample?: boolean;
          property_group_id?: string;
          reason?: string;
          short_minutes?: number;
          skill?: string;
          source?: string;
          status?: string;
          updated_at?: string;
          window_end?: string | null;
          window_start?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "hiring_needs_decided_by_fkey";
            columns: ["decided_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "hiring_needs_property_group_id_fkey";
            columns: ["property_group_id"];
            isOneToOne: false;
            referencedRelation: "property_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_settings: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          go_live_on: string | null;
          id: string;
          inspect_arrivals: boolean;
          inspection_pass_score: number;
          inspection_rate: number;
          is_sample: boolean;
          languages: string[];
          measure: string;
          overload_tolerance_minutes: number;
          property_id: string;
          shift_end: string;
          shift_start: string;
          stayover_every_days: number;
          stayover_skip_dnd: boolean;
          target_minutes_per_occupied_room: number | null;
          tasks_enabled: boolean;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          go_live_on?: string | null;
          id?: string;
          inspect_arrivals?: boolean;
          inspection_pass_score?: number;
          inspection_rate?: number;
          is_sample?: boolean;
          languages?: string[];
          measure?: string;
          overload_tolerance_minutes?: number;
          property_id: string;
          shift_end?: string;
          shift_start?: string;
          stayover_every_days?: number;
          stayover_skip_dnd?: boolean;
          target_minutes_per_occupied_room?: number | null;
          tasks_enabled?: boolean;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          go_live_on?: string | null;
          id?: string;
          inspect_arrivals?: boolean;
          inspection_pass_score?: number;
          inspection_rate?: number;
          is_sample?: boolean;
          languages?: string[];
          measure?: string;
          overload_tolerance_minutes?: number;
          property_id?: string;
          shift_end?: string;
          shift_start?: string;
          stayover_every_days?: number;
          stayover_skip_dnd?: boolean;
          target_minutes_per_occupied_room?: number | null;
          tasks_enabled?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_settings_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: true;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_task_rules: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          enabled: boolean;
          event: string;
          id: string;
          is_sample: boolean;
          minutes_override: number | null;
          priority: string;
          property_id: string;
          title: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          enabled?: boolean;
          event: string;
          id?: string;
          is_sample?: boolean;
          minutes_override?: number | null;
          priority?: string;
          property_id: string;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          enabled?: boolean;
          event?: string;
          id?: string;
          is_sample?: boolean;
          minutes_override?: number | null;
          priority?: string;
          property_id?: string;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_task_rules_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      hotel_zones: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          kind: string;
          name: string;
          property_id: string;
          sort: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          name: string;
          property_id: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          name?: string;
          property_id?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "hotel_zones_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      import_runs: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          created_at: string;
          dry_run_id: string | null;
          error: string | null;
          id: string;
          is_sample: boolean;
          mode: string;
          report: NonNullable<Json>;
          requested_by: string | null;
          status: string;
          system: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          dry_run_id?: string | null;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          mode: string;
          report?: NonNullable<Json>;
          requested_by?: string | null;
          status?: string;
          system?: string;
          updated_at?: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          dry_run_id?: string | null;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          mode?: string;
          report?: NonNullable<Json>;
          requested_by?: string | null;
          status?: string;
          system?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "import_runs_dry_run_id_fkey";
            columns: ["dry_run_id"];
            isOneToOne: false;
            referencedRelation: "import_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      inspections: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          attendant_id: string | null;
          cleaned_job_id: string | null;
          created_at: string;
          critical_failed: boolean;
          failed_items: NonNullable<Json>;
          id: string;
          inspected_at: string;
          inspector_id: string | null;
          is_sample: boolean;
          job_id: string;
          pass_score: number;
          passed: boolean;
          property_id: string;
          reclean_job_id: string | null;
          room_type: string | null;
          score: number;
          template_id: string | null;
          template_version: number | null;
          unit_id: string | null;
          updated_at: string;
          work_order_ids: string[];
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          attendant_id?: string | null;
          cleaned_job_id?: string | null;
          created_at?: string;
          critical_failed?: boolean;
          failed_items?: NonNullable<Json>;
          id?: string;
          inspected_at?: string;
          inspector_id?: string | null;
          is_sample?: boolean;
          job_id: string;
          pass_score: number;
          passed: boolean;
          property_id: string;
          reclean_job_id?: string | null;
          room_type?: string | null;
          score: number;
          template_id?: string | null;
          template_version?: number | null;
          unit_id?: string | null;
          updated_at?: string;
          work_order_ids?: string[];
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          attendant_id?: string | null;
          cleaned_job_id?: string | null;
          created_at?: string;
          critical_failed?: boolean;
          failed_items?: NonNullable<Json>;
          id?: string;
          inspected_at?: string;
          inspector_id?: string | null;
          is_sample?: boolean;
          job_id?: string;
          pass_score?: number;
          passed?: boolean;
          property_id?: string;
          reclean_job_id?: string | null;
          room_type?: string | null;
          score?: number;
          template_id?: string | null;
          template_version?: number | null;
          unit_id?: string | null;
          updated_at?: string;
          work_order_ids?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "inspections_attendant_id_fkey";
            columns: ["attendant_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_cleaned_job_id_fkey";
            columns: ["cleaned_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_inspector_id_fkey";
            columns: ["inspector_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_reclean_job_id_fkey";
            columns: ["reclean_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_template_id_fkey";
            columns: ["template_id"];
            isOneToOne: false;
            referencedRelation: "checklist_templates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inspections_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      integration_connections: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          credential_id: string | null;
          error_rate: number | null;
          health_status: string;
          id: string;
          is_sample: boolean;
          last_error: string | null;
          last_run_at: string | null;
          last_success_at: string | null;
          mcp_server_url: string | null;
          mode: Database["public"]["Enums"]["connection_mode"];
          rate_limit_remaining: number | null;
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
          error_rate?: number | null;
          health_status?: string;
          id?: string;
          is_sample?: boolean;
          last_error?: string | null;
          last_run_at?: string | null;
          last_success_at?: string | null;
          mcp_server_url?: string | null;
          mode?: Database["public"]["Enums"]["connection_mode"];
          rate_limit_remaining?: number | null;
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
          error_rate?: number | null;
          health_status?: string;
          id?: string;
          is_sample?: boolean;
          last_error?: string | null;
          last_run_at?: string | null;
          last_success_at?: string | null;
          mcp_server_url?: string | null;
          mode?: Database["public"]["Enums"]["connection_mode"];
          rate_limit_remaining?: number | null;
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
      integration_runs: {
        Row: {
          connection_id: string | null;
          created_at: string;
          error_count: number;
          finished_at: string | null;
          id: string;
          is_sample: boolean;
          kind: string;
          records_changed: number;
          records_read: number;
          retries: number;
          started_at: string;
          status: string;
          summary: NonNullable<Json>;
          system: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          connection_id?: string | null;
          created_at?: string;
          error_count?: number;
          finished_at?: string | null;
          id?: string;
          is_sample?: boolean;
          kind: string;
          records_changed?: number;
          records_read?: number;
          retries?: number;
          started_at?: string;
          status?: string;
          summary?: NonNullable<Json>;
          system: string;
          updated_at?: string;
        };
        Update: {
          connection_id?: string | null;
          created_at?: string;
          error_count?: number;
          finished_at?: string | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          records_changed?: number;
          records_read?: number;
          retries?: number;
          started_at?: string;
          status?: string;
          summary?: NonNullable<Json>;
          system?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "integration_runs_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "integration_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      integration_writes: {
        Row: {
          agent_run_id: string | null;
          connection_id: string | null;
          created_at: string;
          decision_id: string | null;
          entity_id: string | null;
          entity_type: string;
          error: string | null;
          id: string;
          is_sample: boolean;
          payload: NonNullable<Json>;
          result: string;
          system: string;
          triggered_by_person: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          agent_run_id?: string | null;
          connection_id?: string | null;
          created_at?: string;
          decision_id?: string | null;
          entity_id?: string | null;
          entity_type: string;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          result?: string;
          system: string;
          triggered_by_person?: string | null;
          updated_at?: string;
        };
        Update: {
          agent_run_id?: string | null;
          connection_id?: string | null;
          created_at?: string;
          decision_id?: string | null;
          entity_id?: string | null;
          entity_type?: string;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          result?: string;
          system?: string;
          triggered_by_person?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "integration_writes_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "integration_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      items: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          asset_id: string | null;
          billable: boolean;
          blocks_room: boolean;
          body: string;
          category_id: string | null;
          completion_note: string;
          cost: number | null;
          created_at: string;
          created_by: string | null;
          due_at: string | null;
          id: string;
          is_sample: boolean;
          job_id: string | null;
          labor_minutes: number | null;
          owner_person_id: string | null;
          parent_id: string | null;
          parts_cost: number;
          pm_due_on: string | null;
          pm_plan_id: string | null;
          priority: string;
          problem_kind: string | null;
          property_id: string | null;
          resolved_at: string | null;
          source: string;
          source_job_id: string | null;
          started_at: string | null;
          status: string;
          title: string;
          type: string;
          unit_id: string | null;
          updated_at: string;
          vendor_eta: string | null;
          vendor_id: string | null;
          vendor_requested_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          asset_id?: string | null;
          billable?: boolean;
          blocks_room?: boolean;
          body?: string;
          category_id?: string | null;
          completion_note?: string;
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          due_at?: string | null;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          labor_minutes?: number | null;
          owner_person_id?: string | null;
          parent_id?: string | null;
          parts_cost?: number;
          pm_due_on?: string | null;
          pm_plan_id?: string | null;
          priority?: string;
          problem_kind?: string | null;
          property_id?: string | null;
          resolved_at?: string | null;
          source?: string;
          source_job_id?: string | null;
          started_at?: string | null;
          status?: string;
          title: string;
          type: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_eta?: string | null;
          vendor_id?: string | null;
          vendor_requested_at?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          asset_id?: string | null;
          billable?: boolean;
          blocks_room?: boolean;
          body?: string;
          category_id?: string | null;
          completion_note?: string;
          cost?: number | null;
          created_at?: string;
          created_by?: string | null;
          due_at?: string | null;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          labor_minutes?: number | null;
          owner_person_id?: string | null;
          parent_id?: string | null;
          parts_cost?: number;
          pm_due_on?: string | null;
          pm_plan_id?: string | null;
          priority?: string;
          problem_kind?: string | null;
          property_id?: string | null;
          resolved_at?: string | null;
          source?: string;
          source_job_id?: string | null;
          started_at?: string | null;
          status?: string;
          title?: string;
          type?: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_eta?: string | null;
          vendor_id?: string | null;
          vendor_requested_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "items_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_owner_person_id_fkey";
            columns: ["owner_person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_parent_id_fkey";
            columns: ["parent_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_pm_plan_id_fkey";
            columns: ["pm_plan_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_source_job_id_fkey";
            columns: ["source_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "items_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      jobs: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          assignee_person_id: string | null;
          billable: boolean;
          category_id: string | null;
          checked_in_at: string | null;
          checked_out_at: string | null;
          created_at: string;
          estimated_minutes: number;
          id: string;
          is_sample: boolean;
          item_id: string | null;
          kind: string;
          notes: string;
          parent_job_id: string | null;
          pay_amount: number | null;
          plan_id: string | null;
          priority_rank: number | null;
          property_id: string;
          required_skills: string[];
          reservation_in_id: string | null;
          reservation_out_id: string | null;
          scheduled_start: string | null;
          skip_reason: string | null;
          source: string;
          status: string;
          task_key: string | null;
          task_type: string | null;
          title: string;
          unit_id: string | null;
          updated_at: string;
          window_end: string;
          window_start: string;
          window_too_short: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          assignee_person_id?: string | null;
          billable?: boolean;
          category_id?: string | null;
          checked_in_at?: string | null;
          checked_out_at?: string | null;
          created_at?: string;
          estimated_minutes?: number;
          id?: string;
          is_sample?: boolean;
          item_id?: string | null;
          kind: string;
          notes?: string;
          parent_job_id?: string | null;
          pay_amount?: number | null;
          plan_id?: string | null;
          priority_rank?: number | null;
          property_id: string;
          required_skills?: string[];
          reservation_in_id?: string | null;
          reservation_out_id?: string | null;
          scheduled_start?: string | null;
          skip_reason?: string | null;
          source?: string;
          status?: string;
          task_key?: string | null;
          task_type?: string | null;
          title?: string;
          unit_id?: string | null;
          updated_at?: string;
          window_end: string;
          window_start: string;
          window_too_short?: never;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          assignee_person_id?: string | null;
          billable?: boolean;
          category_id?: string | null;
          checked_in_at?: string | null;
          checked_out_at?: string | null;
          created_at?: string;
          estimated_minutes?: number;
          id?: string;
          is_sample?: boolean;
          item_id?: string | null;
          kind?: string;
          notes?: string;
          parent_job_id?: string | null;
          pay_amount?: number | null;
          plan_id?: string | null;
          priority_rank?: number | null;
          property_id?: string;
          required_skills?: string[];
          reservation_in_id?: string | null;
          reservation_out_id?: string | null;
          scheduled_start?: string | null;
          skip_reason?: string | null;
          source?: string;
          status?: string;
          task_key?: string | null;
          task_type?: string | null;
          title?: string;
          unit_id?: string | null;
          updated_at?: string;
          window_end?: string;
          window_start?: string;
          window_too_short?: never;
        };
        Relationships: [
          {
            foreignKeyName: "jobs_assignee_person_id_fkey";
            columns: ["assignee_person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_parent_job_id_fkey";
            columns: ["parent_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "maintenance_plans";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_reservation_in_fk";
            columns: ["reservation_in_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_reservation_out_fk";
            columns: ["reservation_out_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      labor_standards: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          clean_type: string | null;
          created_at: string;
          credits: number | null;
          id: string;
          is_sample: boolean;
          job_kind: string;
          minutes: number;
          notes: string;
          property_id: string | null;
          room_type: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          clean_type?: string | null;
          created_at?: string;
          credits?: number | null;
          id?: string;
          is_sample?: boolean;
          job_kind: string;
          minutes: number;
          notes?: string;
          property_id?: string | null;
          room_type?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          clean_type?: string | null;
          created_at?: string;
          credits?: number | null;
          id?: string;
          is_sample?: boolean;
          job_kind?: string;
          minutes?: number;
          notes?: string;
          property_id?: string | null;
          room_type?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "labor_standards_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      lost_found_items: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          description: string;
          found_at: string;
          found_by: string | null;
          id: string;
          is_sample: boolean;
          job_id: string | null;
          matched_reservation_id: string | null;
          notes: string;
          property_id: string;
          status: string;
          storage_spot: string | null;
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          description: string;
          found_at?: string;
          found_by?: string | null;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          matched_reservation_id?: string | null;
          notes?: string;
          property_id: string;
          status?: string;
          storage_spot?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          description?: string;
          found_at?: string;
          found_by?: string | null;
          id?: string;
          is_sample?: boolean;
          job_id?: string | null;
          matched_reservation_id?: string | null;
          notes?: string;
          property_id?: string;
          status?: string;
          storage_spot?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lost_found_items_found_by_fkey";
            columns: ["found_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lost_found_items_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lost_found_items_matched_reservation_id_fkey";
            columns: ["matched_reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lost_found_items_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lost_found_items_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      maintenance_plans: {
        Row: {
          active: boolean;
          archived_at: string | null;
          archived_by: string | null;
          asset_id: string | null;
          assignee_person_id: string | null;
          blocks_room: boolean;
          body: string;
          category_id: string | null;
          created_at: string;
          estimated_minutes: number | null;
          every_count: number;
          every_unit: string;
          id: string;
          is_sample: boolean;
          last_generated_on: string | null;
          lead_days: number;
          next_due_on: string;
          priority: string;
          property_id: string;
          rooms_per_run: number | null;
          title: string;
          unit_id: string | null;
          updated_at: string;
          vendor_id: string | null;
          work_type: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          asset_id?: string | null;
          assignee_person_id?: string | null;
          blocks_room?: boolean;
          body?: string;
          category_id?: string | null;
          created_at?: string;
          estimated_minutes?: number | null;
          every_count: number;
          every_unit: string;
          id?: string;
          is_sample?: boolean;
          last_generated_on?: string | null;
          lead_days?: number;
          next_due_on: string;
          priority?: string;
          property_id: string;
          rooms_per_run?: number | null;
          title: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_id?: string | null;
          work_type?: string;
        };
        Update: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          asset_id?: string | null;
          assignee_person_id?: string | null;
          blocks_room?: boolean;
          body?: string;
          category_id?: string | null;
          created_at?: string;
          estimated_minutes?: number | null;
          every_count?: number;
          every_unit?: string;
          id?: string;
          is_sample?: boolean;
          last_generated_on?: string | null;
          lead_days?: number;
          next_due_on?: string;
          priority?: string;
          property_id?: string;
          rooms_per_run?: number | null;
          title?: string;
          unit_id?: string | null;
          updated_at?: string;
          vendor_id?: string | null;
          work_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "maintenance_plans_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_assignee_person_id_fkey";
            columns: ["assignee_person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "maintenance_plans_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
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
      notification_preferences: {
        Row: {
          alert_type: string;
          channels: string[];
          created_at: string;
          id: string;
          is_sample: boolean;
          person_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          alert_type: string;
          channels?: string[];
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id: string;
          updated_at?: string;
        };
        Update: {
          alert_type?: string;
          channels?: string[];
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_preferences_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: {
          alert_type: string;
          attempts: number;
          body: string;
          channel: string;
          created_at: string;
          decision_id: string | null;
          delivered_at: string | null;
          error: string | null;
          id: string;
          is_sample: boolean;
          link_path: string | null;
          person_id: string;
          provider_message_id: string | null;
          read_at: string | null;
          send_after: string;
          sent_at: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          alert_type: string;
          attempts?: number;
          body?: string;
          channel: string;
          created_at?: string;
          decision_id?: string | null;
          delivered_at?: string | null;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          link_path?: string | null;
          person_id: string;
          provider_message_id?: string | null;
          read_at?: string | null;
          send_after?: string;
          sent_at?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          alert_type?: string;
          attempts?: number;
          body?: string;
          channel?: string;
          created_at?: string;
          decision_id?: string | null;
          delivered_at?: string | null;
          error?: string | null;
          id?: string;
          is_sample?: boolean;
          link_path?: string | null;
          person_id?: string;
          provider_message_id?: string | null;
          read_at?: string | null;
          send_after?: string;
          sent_at?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_decision_id_fkey";
            columns: ["decision_id"];
            isOneToOne: false;
            referencedRelation: "decisions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      pay_periods: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          ends_on: string;
          exported_at: string | null;
          exported_by: string | null;
          id: string;
          is_sample: boolean;
          notes: string;
          starts_on: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ends_on: string;
          exported_at?: string | null;
          exported_by?: string | null;
          id?: string;
          is_sample?: boolean;
          notes?: string;
          starts_on: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ends_on?: string;
          exported_at?: string | null;
          exported_by?: string | null;
          id?: string;
          is_sample?: boolean;
          notes?: string;
          starts_on?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pay_periods_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pay_periods_exported_by_fkey";
            columns: ["exported_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      pay_rates: {
        Row: {
          amount: number;
          archived_at: string | null;
          archived_by: string | null;
          basis: string;
          category_id: string | null;
          created_at: string;
          effective_from: string | null;
          effective_to: string | null;
          id: string;
          is_sample: boolean;
          job_kind: string | null;
          notes: string;
          person_id: string | null;
          property_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          archived_at?: string | null;
          archived_by?: string | null;
          basis: string;
          category_id?: string | null;
          created_at?: string;
          effective_from?: string | null;
          effective_to?: string | null;
          id?: string;
          is_sample?: boolean;
          job_kind?: string | null;
          notes?: string;
          person_id?: string | null;
          property_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          archived_at?: string | null;
          archived_by?: string | null;
          basis?: string;
          category_id?: string | null;
          created_at?: string;
          effective_from?: string | null;
          effective_to?: string | null;
          id?: string;
          is_sample?: boolean;
          job_kind?: string | null;
          notes?: string;
          person_id?: string | null;
          property_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pay_rates_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pay_rates_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pay_rates_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      payroll_lines: {
        Row: {
          amount: number;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          employment_type: string | null;
          id: string;
          is_sample: boolean;
          job_ids: string[];
          jobs: number;
          minutes: number;
          pay_basis: string;
          pay_period_id: string;
          person_id: string;
          shift_ids: string[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          employment_type?: string | null;
          id?: string;
          is_sample?: boolean;
          job_ids?: string[];
          jobs: number;
          minutes: number;
          pay_basis?: string;
          pay_period_id: string;
          person_id: string;
          shift_ids?: string[];
          updated_at?: string;
        };
        Update: {
          amount?: number;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          employment_type?: string | null;
          id?: string;
          is_sample?: boolean;
          job_ids?: string[];
          jobs?: number;
          minutes?: number;
          pay_basis?: string;
          pay_period_id?: string;
          person_id?: string;
          shift_ids?: string[];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payroll_lines_pay_period_id_fkey";
            columns: ["pay_period_id"];
            isOneToOne: false;
            referencedRelation: "pay_periods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payroll_lines_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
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
          home_latitude: number | null;
          home_longitude: number | null;
          id: string;
          is_sample: boolean;
          kind: string;
          phone: string | null;
          skills: string[];
          updated_at: string;
          user_id: string | null;
          uses_time_clock: boolean;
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
          home_latitude?: number | null;
          home_longitude?: number | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          phone?: string | null;
          skills?: string[];
          updated_at?: string;
          user_id?: string | null;
          uses_time_clock?: boolean;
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
          home_latitude?: number | null;
          home_longitude?: number | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          phone?: string | null;
          skills?: string[];
          updated_at?: string;
          user_id?: string | null;
          uses_time_clock?: boolean;
        };
        Relationships: [];
      };
      pms_events: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          connection_id: string | null;
          created_at: string;
          event_id: string;
          event_type: string;
          id: string;
          is_sample: boolean;
          payload: NonNullable<Json>;
          processed_at: string | null;
          property_id: string | null;
          received_at: string;
          system: Database["public"]["Enums"]["pms_system"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          connection_id?: string | null;
          created_at?: string;
          event_id: string;
          event_type: string;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          processed_at?: string | null;
          property_id?: string | null;
          received_at?: string;
          system: Database["public"]["Enums"]["pms_system"];
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          connection_id?: string | null;
          created_at?: string;
          event_id?: string;
          event_type?: string;
          id?: string;
          is_sample?: boolean;
          payload?: NonNullable<Json>;
          processed_at?: string | null;
          property_id?: string | null;
          received_at?: string;
          system?: Database["public"]["Enums"]["pms_system"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pms_events_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "integration_connections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pms_events_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      properties: {
        Row: {
          address: string | null;
          airbnb_url: string | null;
          aliases: string[];
          archived_at: string | null;
          archived_by: string | null;
          bathrooms: number | null;
          bedrooms: number | null;
          beds_summary: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at: string;
          default_checkin_time: string | null;
          default_checkout_time: string | null;
          direct_booking_url: string | null;
          floors: number | null;
          group_id: string | null;
          has_hot_tub: boolean | null;
          has_pool: boolean | null;
          id: string;
          is_sample: boolean;
          latitude: number | null;
          longitude: number | null;
          max_occupancy: number | null;
          min_max_nights: string | null;
          name: string;
          notes: string | null;
          notion_page_id: string | null;
          parking: string | null;
          pets: string | null;
          photos_url: string | null;
          pms_property_id: string | null;
          pms_system: Database["public"]["Enums"]["pms_system"] | null;
          square_feet: number | null;
          status: string;
          timezone: string;
          trash_day: string | null;
          turnover_minutes: number | null;
          updated_at: string;
          vrbo_url: string | null;
          year_built: number | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          airbnb_url?: string | null;
          aliases?: string[];
          archived_at?: string | null;
          archived_by?: string | null;
          bathrooms?: number | null;
          bedrooms?: number | null;
          beds_summary?: string | null;
          business_unit: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          default_checkin_time?: string | null;
          default_checkout_time?: string | null;
          direct_booking_url?: string | null;
          floors?: number | null;
          group_id?: string | null;
          has_hot_tub?: boolean | null;
          has_pool?: boolean | null;
          id?: string;
          is_sample?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          max_occupancy?: number | null;
          min_max_nights?: string | null;
          name: string;
          notes?: string | null;
          notion_page_id?: string | null;
          parking?: string | null;
          pets?: string | null;
          photos_url?: string | null;
          pms_property_id?: string | null;
          pms_system?: Database["public"]["Enums"]["pms_system"] | null;
          square_feet?: number | null;
          status?: string;
          timezone?: string;
          trash_day?: string | null;
          turnover_minutes?: number | null;
          updated_at?: string;
          vrbo_url?: string | null;
          year_built?: number | null;
        };
        Update: {
          address?: string | null;
          airbnb_url?: string | null;
          aliases?: string[];
          archived_at?: string | null;
          archived_by?: string | null;
          bathrooms?: number | null;
          bedrooms?: number | null;
          beds_summary?: string | null;
          business_unit?: Database["public"]["Enums"]["business_unit"];
          created_at?: string;
          default_checkin_time?: string | null;
          default_checkout_time?: string | null;
          direct_booking_url?: string | null;
          floors?: number | null;
          group_id?: string | null;
          has_hot_tub?: boolean | null;
          has_pool?: boolean | null;
          id?: string;
          is_sample?: boolean;
          latitude?: number | null;
          longitude?: number | null;
          max_occupancy?: number | null;
          min_max_nights?: string | null;
          name?: string;
          notes?: string | null;
          notion_page_id?: string | null;
          parking?: string | null;
          pets?: string | null;
          photos_url?: string | null;
          pms_property_id?: string | null;
          pms_system?: Database["public"]["Enums"]["pms_system"] | null;
          square_feet?: number | null;
          status?: string;
          timezone?: string;
          trash_day?: string | null;
          turnover_minutes?: number | null;
          updated_at?: string;
          vrbo_url?: string | null;
          year_built?: number | null;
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
      property_access_codes: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          kind: string;
          label: string;
          location: string;
          property_id: string;
          rotated_at: string | null;
          set_by: string | null;
          source: string;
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
          label: string;
          location?: string;
          property_id: string;
          rotated_at?: string | null;
          set_by?: string | null;
          source?: string;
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
          location?: string;
          property_id?: string;
          rotated_at?: string | null;
          set_by?: string | null;
          source?: string;
          updated_at?: string;
          vault_secret_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "property_access_codes_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      property_access_info: {
        Row: {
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
      property_sections: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          audience: string;
          body_md: string;
          created_at: string;
          fields: NonNullable<Json>;
          id: string;
          is_sample: boolean;
          position: number;
          property_id: string;
          section_key: string;
          source: string;
          source_ref: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          audience?: string;
          body_md?: string;
          created_at?: string;
          fields?: NonNullable<Json>;
          id?: string;
          is_sample?: boolean;
          position?: number;
          property_id: string;
          section_key: string;
          source?: string;
          source_ref?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          audience?: string;
          body_md?: string;
          created_at?: string;
          fields?: NonNullable<Json>;
          id?: string;
          is_sample?: boolean;
          position?: number;
          property_id?: string;
          section_key?: string;
          source?: string;
          source_ref?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "property_sections_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      reservations: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          check_in: string;
          check_in_time: string | null;
          check_out: string;
          check_out_time: string | null;
          created_at: string;
          external_id: string;
          guest_count: number | null;
          guest_name: string | null;
          id: string;
          is_sample: boolean;
          last_synced_at: string;
          property_id: string;
          source_updated_at: string | null;
          status: string;
          system: Database["public"]["Enums"]["pms_system"];
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          check_in: string;
          check_in_time?: string | null;
          check_out: string;
          check_out_time?: string | null;
          created_at?: string;
          external_id: string;
          guest_count?: number | null;
          guest_name?: string | null;
          id?: string;
          is_sample?: boolean;
          last_synced_at?: string;
          property_id: string;
          source_updated_at?: string | null;
          status: string;
          system: Database["public"]["Enums"]["pms_system"];
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          check_in?: string;
          check_in_time?: string | null;
          check_out?: string;
          check_out_time?: string | null;
          created_at?: string;
          external_id?: string;
          guest_count?: number | null;
          guest_name?: string | null;
          id?: string;
          is_sample?: boolean;
          last_synced_at?: string;
          property_id?: string;
          source_updated_at?: string | null;
          status?: string;
          system?: Database["public"]["Enums"]["pms_system"];
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      rollout_steps: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          done_at: string | null;
          done_by: string | null;
          id: string;
          is_sample: boolean;
          note: string;
          property_id: string;
          step_key: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          done_at?: string | null;
          done_by?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          property_id: string;
          step_key: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          done_at?: string | null;
          done_by?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          property_id?: string;
          step_key?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rollout_steps_done_by_fkey";
            columns: ["done_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rollout_steps_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      room_status_history: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          changed_by: string | null;
          created_at: string;
          dnd: boolean | null;
          from_status: string | null;
          id: string;
          is_sample: boolean;
          note: string;
          property_id: string;
          source: string;
          to_status: string;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          changed_by?: string | null;
          created_at?: string;
          dnd?: boolean | null;
          from_status?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          property_id: string;
          source?: string;
          to_status: string;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          changed_by?: string | null;
          created_at?: string;
          dnd?: boolean | null;
          from_status?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          property_id?: string;
          source?: string;
          to_status?: string;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "room_status_history_changed_by_fkey";
            columns: ["changed_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_status_history_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "room_status_history_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      section_templates: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          audience: string;
          created_at: string;
          default_fields: NonNullable<Json>;
          id: string;
          is_sample: boolean;
          position: number;
          section_key: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          audience?: string;
          created_at?: string;
          default_fields?: NonNullable<Json>;
          id?: string;
          is_sample?: boolean;
          position: number;
          section_key: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          audience?: string;
          created_at?: string;
          default_fields?: NonNullable<Json>;
          id?: string;
          is_sample?: boolean;
          position?: number;
          section_key?: string;
          title?: string;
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
      shifts: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          ended_at: string | null;
          id: string;
          is_sample: boolean;
          note: string;
          person_id: string;
          source: string;
          started_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          person_id: string;
          source?: string;
          started_at: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          is_sample?: boolean;
          note?: string;
          person_id?: string;
          source?: string;
          started_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "shifts_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      short_links: {
        Row: {
          code: string;
          created_at: string;
          expires_at: string;
          id: string;
          is_sample: boolean;
          person_id: string | null;
          target_path: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          target_path: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          target_path?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "short_links_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      sms_consent_events: {
        Row: {
          created_at: string;
          event: string;
          id: string;
          is_sample: boolean;
          person_id: string | null;
          phone_e164: string;
          source: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          phone_e164: string;
          source?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          event?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string | null;
          phone_e164?: string;
          source?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sms_consent_events_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      sms_consents: {
        Row: {
          confirm_code_hash: string | null;
          confirm_expires_at: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          opted_in_at: string | null;
          opted_out_at: string | null;
          person_id: string;
          phone_e164: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          confirm_code_hash?: string | null;
          confirm_expires_at?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          opted_in_at?: string | null;
          opted_out_at?: string | null;
          person_id: string;
          phone_e164: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          confirm_code_hash?: string | null;
          confirm_expires_at?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          opted_in_at?: string | null;
          opted_out_at?: string | null;
          person_id?: string;
          phone_e164?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sms_consents_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: true;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      supply_items: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          category: string;
          cost_each: number | null;
          counted_at: string | null;
          counted_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          name: string;
          on_hand: number;
          par_level: number;
          per_departure: number;
          per_stayover: number;
          property_id: string;
          reorder_at: number;
          source: string | null;
          storage_spot: string | null;
          unit: string;
          updated_at: string;
          usage_carry: number;
          zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          category?: string;
          cost_each?: number | null;
          counted_at?: string | null;
          counted_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name: string;
          on_hand?: number;
          par_level: number;
          per_departure?: number;
          per_stayover?: number;
          property_id: string;
          reorder_at: number;
          source?: string | null;
          storage_spot?: string | null;
          unit?: string;
          updated_at?: string;
          usage_carry?: number;
          zone_id?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          category?: string;
          cost_each?: number | null;
          counted_at?: string | null;
          counted_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name?: string;
          on_hand?: number;
          par_level?: number;
          per_departure?: number;
          per_stayover?: number;
          property_id?: string;
          reorder_at?: number;
          source?: string | null;
          storage_spot?: string | null;
          unit?: string;
          updated_at?: string;
          usage_carry?: number;
          zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "supply_items_counted_by_fkey";
            columns: ["counted_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_items_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_items_zone_id_fkey";
            columns: ["zone_id"];
            isOneToOne: false;
            referencedRelation: "hotel_zones";
            referencedColumns: ["id"];
          },
        ];
      };
      supply_order_lines: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          name: string;
          order_id: string;
          quantity: number;
          supply_item_id: string;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name: string;
          order_id: string;
          quantity: number;
          supply_item_id: string;
          unit: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          name?: string;
          order_id?: string;
          quantity?: number;
          supply_item_id?: string;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supply_order_lines_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "supply_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_order_lines_supply_item_id_fkey";
            columns: ["supply_item_id"];
            isOneToOne: false;
            referencedRelation: "supply_items";
            referencedColumns: ["id"];
          },
        ];
      };
      supply_orders: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          notes: string;
          ordered_at: string | null;
          property_id: string;
          received_at: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          notes?: string;
          ordered_at?: string | null;
          property_id: string;
          received_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          notes?: string;
          ordered_at?: string | null;
          property_id?: string;
          received_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supply_orders_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_orders_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      supply_usage: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          cost: number | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          job_id: string;
          property_id: string;
          quantity: number;
          supply_item_id: string;
          updated_at: string;
          used_on: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          cost?: number | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id: string;
          property_id: string;
          quantity: number;
          supply_item_id: string;
          updated_at?: string;
          used_on: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          cost?: number | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          job_id?: string;
          property_id?: string;
          quantity?: number;
          supply_item_id?: string;
          updated_at?: string;
          used_on?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supply_usage_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_usage_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supply_usage_supply_item_id_fkey";
            columns: ["supply_item_id"];
            isOneToOne: false;
            referencedRelation: "supply_items";
            referencedColumns: ["id"];
          },
        ];
      };
      sync_conflicts: {
        Row: {
          created_at: string;
          entity_id: string | null;
          entity_type: string;
          external_id: string | null;
          field: string;
          id: string;
          is_sample: boolean;
          ours: Json | null;
          property_id: string | null;
          resolution: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          system: string;
          theirs: Json | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entity_id?: string | null;
          entity_type: string;
          external_id?: string | null;
          field: string;
          id?: string;
          is_sample?: boolean;
          ours?: Json | null;
          property_id?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          system: string;
          theirs?: Json | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          entity_id?: string | null;
          entity_type?: string;
          external_id?: string | null;
          field?: string;
          id?: string;
          is_sample?: boolean;
          ours?: Json | null;
          property_id?: string | null;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          system?: string;
          theirs?: Json | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sync_conflicts_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      time_entries: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          ended_at: string | null;
          id: string;
          is_sample: boolean;
          item_id: string | null;
          job_id: string | null;
          note: string;
          person_id: string;
          property_id: string;
          source: string;
          started_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          is_sample?: boolean;
          item_id?: string | null;
          job_id?: string | null;
          note?: string;
          person_id: string;
          property_id: string;
          source?: string;
          started_at: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          is_sample?: boolean;
          item_id?: string | null;
          job_id?: string | null;
          note?: string;
          person_id?: string;
          property_id?: string;
          source?: string;
          started_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_entries_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
        ];
      };
      time_off: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          ends_at: string;
          id: string;
          is_sample: boolean;
          person_id: string;
          reason: string;
          starts_at: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          ends_at: string;
          id?: string;
          is_sample?: boolean;
          person_id: string;
          reason?: string;
          starts_at: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          ends_at?: string;
          id?: string;
          is_sample?: boolean;
          person_id?: string;
          reason?: string;
          starts_at?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_off_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };
      units: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          created_at: string;
          dnd: boolean;
          floor: string | null;
          hk_status: string;
          hk_status_at: string | null;
          hk_status_by: string | null;
          id: string;
          is_sample: boolean;
          name: string;
          out_of_order_reason: string | null;
          pms_room_status: string | null;
          pms_status_at: string | null;
          pms_unit_id: string | null;
          property_id: string;
          room_type: string | null;
          sort: number;
          updated_at: string;
          zone_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          dnd?: boolean;
          floor?: string | null;
          hk_status?: string;
          hk_status_at?: string | null;
          hk_status_by?: string | null;
          id?: string;
          is_sample?: boolean;
          name: string;
          out_of_order_reason?: string | null;
          pms_room_status?: string | null;
          pms_status_at?: string | null;
          pms_unit_id?: string | null;
          property_id: string;
          room_type?: string | null;
          sort?: number;
          updated_at?: string;
          zone_id?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          created_at?: string;
          dnd?: boolean;
          floor?: string | null;
          hk_status?: string;
          hk_status_at?: string | null;
          hk_status_by?: string | null;
          id?: string;
          is_sample?: boolean;
          name?: string;
          out_of_order_reason?: string | null;
          pms_room_status?: string | null;
          pms_status_at?: string | null;
          pms_unit_id?: string | null;
          property_id?: string;
          room_type?: string | null;
          sort?: number;
          updated_at?: string;
          zone_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "units_hk_status_by_fkey";
            columns: ["hk_status_by"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "units_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "units_zone_id_fkey";
            columns: ["zone_id"];
            isOneToOne: false;
            referencedRelation: "hotel_zones";
            referencedColumns: ["id"];
          },
        ];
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
      vendor_documents: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          content_type: string | null;
          created_at: string;
          expires_on: string | null;
          file_path: string | null;
          id: string;
          is_sample: boolean;
          kind: string;
          reminded_at: string | null;
          title: string;
          updated_at: string;
          uploaded_by: string | null;
          vendor_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          content_type?: string | null;
          created_at?: string;
          expires_on?: string | null;
          file_path?: string | null;
          id?: string;
          is_sample?: boolean;
          kind: string;
          reminded_at?: string | null;
          title: string;
          updated_at?: string;
          uploaded_by?: string | null;
          vendor_id: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          content_type?: string | null;
          created_at?: string;
          expires_on?: string | null;
          file_path?: string | null;
          id?: string;
          is_sample?: boolean;
          kind?: string;
          reminded_at?: string | null;
          title?: string;
          updated_at?: string;
          uploaded_by?: string | null;
          vendor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "vendor_documents_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      vendors: {
        Row: {
          active: boolean;
          archived_at: string | null;
          archived_by: string | null;
          contact_name: string | null;
          created_at: string;
          email: string | null;
          id: string;
          is_sample: boolean;
          name: string;
          notes: string;
          phone: string | null;
          preferred: boolean;
          service_area: string | null;
          services: string[];
          updated_at: string;
          website: string | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          contact_name?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          is_sample?: boolean;
          name: string;
          notes?: string;
          phone?: string | null;
          preferred?: boolean;
          service_area?: string | null;
          services?: string[];
          updated_at?: string;
          website?: string | null;
        };
        Update: {
          active?: boolean;
          archived_at?: string | null;
          archived_by?: string | null;
          contact_name?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          is_sample?: boolean;
          name?: string;
          notes?: string;
          phone?: string | null;
          preferred?: boolean;
          service_area?: string | null;
          services?: string[];
          updated_at?: string;
          website?: string | null;
        };
        Relationships: [];
      };
      work_categories: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          color: string;
          created_at: string;
          default_minutes: number | null;
          id: string;
          is_sample: boolean;
          name: string;
          project_clock: boolean;
          skill: string | null;
          slug: string;
          sort: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          color?: string;
          created_at?: string;
          default_minutes?: number | null;
          id?: string;
          is_sample?: boolean;
          name: string;
          project_clock?: boolean;
          skill?: string | null;
          slug: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          color?: string;
          created_at?: string;
          default_minutes?: number | null;
          id?: string;
          is_sample?: boolean;
          name?: string;
          project_clock?: boolean;
          skill?: string | null;
          slug?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      work_order_parts: {
        Row: {
          archived_at: string | null;
          archived_by: string | null;
          bought_from: string | null;
          cost: number | null;
          created_at: string;
          id: string;
          is_sample: boolean;
          item_id: string;
          name: string;
          property_id: string;
          quantity: number;
          source: string;
          supply_item_id: string | null;
          unit: string;
          unit_cost: number | null;
          updated_at: string;
          used_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          archived_by?: string | null;
          bought_from?: string | null;
          cost?: number | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          item_id: string;
          name: string;
          property_id: string;
          quantity: number;
          source: string;
          supply_item_id?: string | null;
          unit?: string;
          unit_cost?: number | null;
          updated_at?: string;
          used_by?: string | null;
        };
        Update: {
          archived_at?: string | null;
          archived_by?: string | null;
          bought_from?: string | null;
          cost?: number | null;
          created_at?: string;
          id?: string;
          is_sample?: boolean;
          item_id?: string;
          name?: string;
          property_id?: string;
          quantity?: number;
          source?: string;
          supply_item_id?: string | null;
          unit?: string;
          unit_cost?: number | null;
          updated_at?: string;
          used_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_order_parts_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_order_parts_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_order_parts_supply_item_id_fkey";
            columns: ["supply_item_id"];
            isOneToOne: false;
            referencedRelation: "supply_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_order_parts_used_by_fkey";
            columns: ["used_by"];
            isOneToOne: false;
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
      add_person: {
        Args: {
          p_all_properties?: boolean;
          p_email: string;
          p_employment_type?: string;
          p_full_name: string;
          p_group?: string;
          p_language?: string;
          p_phone?: string;
          p_property?: string;
          p_role: Database["public"]["Enums"]["app_role"];
        };
        Returns: string;
      };
      add_work_order_part: {
        Args: {
          p_bought_from?: string;
          p_name?: string;
          p_quantity: number;
          p_supply_item?: string;
          p_unit?: string;
          p_unit_cost?: number;
          p_work_order: string;
        };
        Returns: string;
      };
      answer_decision: {
        Args: { p_answer: Json; p_decision: string };
        Returns: {
          agent_run_id: string | null;
          answer: Json | null;
          answered_at: string | null;
          answered_by: string | null;
          archived_at: string | null;
          archived_by: string | null;
          assigned_person: string | null;
          assigned_role: Database["public"]["Enums"]["app_role"] | null;
          context: string;
          created_at: string;
          dedupe_key: string | null;
          due_at: string | null;
          escalated_at: string | null;
          escalation_level: number;
          execution_result: Json | null;
          home_entity_id: string | null;
          home_entity_type: string;
          id: string;
          is_sample: boolean;
          kind: string;
          linked: NonNullable<Json>;
          options: NonNullable<Json>;
          property_id: string | null;
          recommendation: string;
          reminder_sent_at: string | null;
          requested_by_agent: string | null;
          requested_by_person: string | null;
          status: string;
          title: string;
          updated_at: string;
          urgency: string;
        };
        SetofOptions: {
          from: "*";
          to: "decisions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      approve_claim: { Args: { p_claim: string }; Returns: undefined };
      approve_pay_period: {
        Args: { p_lines: Json; p_period: string };
        Returns: undefined;
      };
      archive_access_code: { Args: { p_code_id: string }; Returns: undefined };
      cancel_decision: {
        Args: { p_decision: string; p_reason: string };
        Returns: undefined;
      };
      clock_in: { Args: { p_at?: string }; Returns: undefined };
      clock_out: { Args: { p_at?: string }; Returns: undefined };
      complete_job: { Args: { p_job: string }; Returns: undefined };
      confirm_sms_opt_in: { Args: { p_code: string }; Returns: boolean };
      count_supply: {
        Args: { p_item: string; p_on_hand: number };
        Returns: string;
      };
      fix_clock_time: {
        Args: {
          p_ended: string;
          p_id: string;
          p_kind: string;
          p_reason: string;
          p_started: string;
        };
        Returns: undefined;
      };
      generate_maintenance_now: {
        Args: { p_property: string };
        Returns: number;
      };
      hk_finish: { Args: { p_at?: string; p_job: string }; Returns: undefined };
      hk_pause: { Args: { p_at?: string; p_job: string }; Returns: undefined };
      hk_start: { Args: { p_at?: string; p_job: string }; Returns: undefined };
      job_accept: { Args: { p_job: string }; Returns: undefined };
      job_check_in: { Args: { p_job: string }; Returns: undefined };
      job_check_out: { Args: { p_job: string }; Returns: undefined };
      job_minutes_worked: { Args: { p_job: string }; Returns: number };
      link_my_person: { Args: Record<PropertyKey, never>; Returns: string };
      log_guest_request: {
        Args: {
          p_details?: string;
          p_source?: string;
          p_type: string;
          p_unit: string;
          p_urgent?: boolean;
        };
        Returns: string;
      };
      mark_pay_period_exported: {
        Args: { p_period: string };
        Returns: undefined;
      };
      my_access: { Args: Record<PropertyKey, never>; Returns: Json };
      new_checklist_version: { Args: { p_template: string }; Returns: string };
      person_busy: {
        Args: { p_from: string; p_person: string; p_to: string };
        Returns: {
          job_id: string;
          latitude: number;
          longitude: number;
          minutes: number;
          property_name: string;
          starts_at: string;
          timezone: string;
          title: string;
        }[];
      };
      project_clock_pause: {
        Args: { p_at?: string; p_item?: string; p_job?: string };
        Returns: undefined;
      };
      project_clock_start: {
        Args: { p_at?: string; p_item?: string; p_job?: string };
        Returns: undefined;
      };
      property_managers: {
        Args: { p_property: string };
        Returns: {
          person_id: string;
          role: Database["public"]["Enums"]["app_role"];
        }[];
      };
      queue_room_status_write: {
        Args: { p_decision: string; p_unit: string };
        Returns: string;
      };
      record_decision_execution: {
        Args: { p_decision: string; p_ok: boolean; p_result: Json };
        Returns: undefined;
      };
      refresh_supply_order: { Args: { p_property: string }; Returns: string };
      remove_work_order_part: { Args: { p_part: string }; Returns: undefined };
      report_problem: {
        Args: {
          p_body: string;
          p_job: string;
          p_kind?: string;
          p_title: string;
          p_urgent?: boolean;
        };
        Returns: string;
      };
      request_decision: {
        Args: {
          p_agent?: string;
          p_context: string;
          p_dedupe_key?: string;
          p_due_at?: string;
          p_home_entity_id: string;
          p_home_entity_type: string;
          p_kind: string;
          p_linked?: Json;
          p_options: Json;
          p_property: string;
          p_recommendation: string;
          p_title: string;
          p_urgency?: string;
        };
        Returns: string;
      };
      resolve_short_link: { Args: { p_code: string }; Returns: string };
      reveal_access_code: { Args: { p_code_id: string }; Returns: string };
      save_integration_credential: {
        Args: {
          p_connection_id: string;
          p_kind: string;
          p_label?: string;
          p_secret: string;
        };
        Returns: string;
      };
      set_access_code: {
        Args: {
          p_code: string;
          p_code_id?: string;
          p_kind: string;
          p_label: string;
          p_location?: string;
          p_property: string;
        };
        Returns: string;
      };
      set_checklist_item: {
        Args: {
          p_checked: boolean;
          p_note?: string;
          p_run_item: string;
          p_value?: string;
        };
        Returns: undefined;
      };
      set_claim_outcome: {
        Args: {
          p_claim: string;
          p_external_ref?: string;
          p_outcome_amount?: number;
          p_status: string;
        };
        Returns: undefined;
      };
      set_guest_request_status: {
        Args: { p_request: string; p_status: string };
        Returns: undefined;
      };
      set_my_language: { Args: { p_language: string }; Returns: undefined };
      set_room_dnd: {
        Args: { p_dnd: boolean; p_unit: string };
        Returns: undefined;
      };
      set_room_status: {
        Args: {
          p_dnd?: boolean;
          p_note?: string;
          p_status: string;
          p_unit: string;
        };
        Returns: Json;
      };
      set_sms_phone: { Args: { p_phone: string }; Returns: undefined };
      set_supply_order_status: {
        Args: { p_order: string; p_status: string };
        Returns: undefined;
      };
      skip_hk_task: {
        Args: { p_job: string; p_reason: string };
        Returns: undefined;
      };
      sms_opt_out: { Args: Record<PropertyKey, never>; Returns: undefined };
      start_checklist: { Args: { p_job: string }; Returns: string };
      take_inspection: { Args: { p_job: string }; Returns: undefined };
      update_my_contact: { Args: { p_phone: string }; Returns: undefined };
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
