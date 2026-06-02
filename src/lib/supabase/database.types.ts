export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      api_keys: {
        Row: {
          created_at: string;
          created_by: string | null;
          fund_id: string | null;
          id: string;
          label: string | null;
          last_used_at: string | null;
          revoked_at: string | null;
          token_hash: string;
          token_prefix: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          fund_id?: string | null;
          id?: string;
          label?: string | null;
          last_used_at?: string | null;
          revoked_at?: string | null;
          token_hash: string;
          token_prefix: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          fund_id?: string | null;
          id?: string;
          label?: string | null;
          last_used_at?: string | null;
          revoked_at?: string | null;
          token_hash?: string;
          token_prefix?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "api_keys_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_keys_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "api_keys_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      company_profiles: {
        Row: {
          business_model: string | null;
          company_name: string | null;
          created_at: string;
          domain: string | null;
          elevator_pitch: string | null;
          extraction: Json | null;
          fields: Json;
          forwarding_chain: Json;
          fund_id: string | null;
          id: string;
          industry: string | null;
          location: string | null;
          message_id: string | null;
          people: Json;
          source: string;
          stage: string | null;
          status: string;
          updated_at: string;
          user_id: string | null;
          website: string | null;
        };
        Insert: {
          business_model?: string | null;
          company_name?: string | null;
          created_at?: string;
          domain?: string | null;
          elevator_pitch?: string | null;
          extraction?: Json | null;
          fields?: Json;
          forwarding_chain?: Json;
          fund_id?: string | null;
          id?: string;
          industry?: string | null;
          location?: string | null;
          message_id?: string | null;
          people?: Json;
          source?: string;
          stage?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          website?: string | null;
        };
        Update: {
          business_model?: string | null;
          company_name?: string | null;
          created_at?: string;
          domain?: string | null;
          elevator_pitch?: string | null;
          extraction?: Json | null;
          fields?: Json;
          forwarding_chain?: Json;
          fund_id?: string | null;
          id?: string;
          industry?: string | null;
          location?: string | null;
          message_id?: string | null;
          people?: Json;
          source?: string;
          stage?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "company_profiles_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "company_profiles_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "inbound_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "company_profiles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      fund_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          fund_id: string;
          id: string;
          invited_by: string | null;
          role: Database["public"]["Enums"]["fund_role"];
          status: Database["public"]["Enums"]["invitation_status"];
          token: string;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email: string;
          expires_at?: string;
          fund_id: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["fund_role"];
          status?: Database["public"]["Enums"]["invitation_status"];
          token?: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          fund_id?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["fund_role"];
          status?: Database["public"]["Enums"]["invitation_status"];
          token?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fund_invitations_accepted_by_fkey";
            columns: ["accepted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fund_invitations_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fund_invitations_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      fund_members: {
        Row: {
          created_at: string;
          fund_id: string;
          role: Database["public"]["Enums"]["fund_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          fund_id: string;
          role?: Database["public"]["Enums"]["fund_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          fund_id?: string;
          role?: Database["public"]["Enums"]["fund_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fund_members_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fund_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      funds: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "funds_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      inbound_attachments: {
        Row: {
          content_length: number | null;
          content_type: string | null;
          created_at: string;
          error: string | null;
          filename: string | null;
          id: string;
          kind: string;
          markdown: string | null;
          message_id: string;
          parse_job_id: string | null;
          parse_status: string;
          pdf_path: string | null;
          resend_attachment_id: string | null;
          storage: string;
          storage_path: string | null;
        };
        Insert: {
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind?: string;
          markdown?: string | null;
          message_id: string;
          parse_job_id?: string | null;
          parse_status?: string;
          pdf_path?: string | null;
          resend_attachment_id?: string | null;
          storage?: string;
          storage_path?: string | null;
        };
        Update: {
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind?: string;
          markdown?: string | null;
          message_id?: string;
          parse_job_id?: string | null;
          parse_status?: string;
          pdf_path?: string | null;
          resend_attachment_id?: string | null;
          storage?: string;
          storage_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inbound_attachments_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "inbound_messages";
            referencedColumns: ["id"];
          },
        ];
      };
      inbound_events: {
        Row: {
          resend_email_id: string | null;
          seen_at: string;
          svix_id: string;
        };
        Insert: {
          resend_email_id?: string | null;
          seen_at?: string;
          svix_id: string;
        };
        Update: {
          resend_email_id?: string | null;
          seen_at?: string;
          svix_id?: string;
        };
        Relationships: [];
      };
      inbound_messages: {
        Row: {
          body_html: string | null;
          body_text: string | null;
          cc_addrs: string[] | null;
          error: string | null;
          forwarding_chain: Json;
          from_email: string | null;
          from_name: string | null;
          fund_id: string | null;
          id: string;
          in_reply_to: string | null;
          mailbox_id: string;
          message_id: string | null;
          notes: string | null;
          processed_at: string | null;
          raw_headers: Json | null;
          received_at: string;
          references_ids: string[] | null;
          resend_email_id: string | null;
          source: string;
          status: string;
          subject: string | null;
          submission: Json | null;
          svix_id: string | null;
          to_addrs: string[] | null;
          user_id: string | null;
        };
        Insert: {
          body_html?: string | null;
          body_text?: string | null;
          cc_addrs?: string[] | null;
          error?: string | null;
          forwarding_chain?: Json;
          from_email?: string | null;
          from_name?: string | null;
          fund_id?: string | null;
          id?: string;
          in_reply_to?: string | null;
          mailbox_id: string;
          message_id?: string | null;
          notes?: string | null;
          processed_at?: string | null;
          raw_headers?: Json | null;
          received_at?: string;
          references_ids?: string[] | null;
          resend_email_id?: string | null;
          source?: string;
          status?: string;
          subject?: string | null;
          submission?: Json | null;
          svix_id?: string | null;
          to_addrs?: string[] | null;
          user_id?: string | null;
        };
        Update: {
          body_html?: string | null;
          body_text?: string | null;
          cc_addrs?: string[] | null;
          error?: string | null;
          forwarding_chain?: Json;
          from_email?: string | null;
          from_name?: string | null;
          fund_id?: string | null;
          id?: string;
          in_reply_to?: string | null;
          mailbox_id?: string;
          message_id?: string | null;
          notes?: string | null;
          processed_at?: string | null;
          raw_headers?: Json | null;
          received_at?: string;
          references_ids?: string[] | null;
          resend_email_id?: string | null;
          source?: string;
          status?: string;
          subject?: string | null;
          submission?: Json | null;
          svix_id?: string | null;
          to_addrs?: string[] | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inbound_messages_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inbound_messages_mailbox_id_fkey";
            columns: ["mailbox_id"];
            isOneToOne: false;
            referencedRelation: "mailboxes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inbound_messages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      mailboxes: {
        Row: {
          created_at: string;
          fund_id: string | null;
          id: string;
          localpart: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          localpart: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          localpart?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "mailboxes_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "mailboxes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string;
          full_name: string | null;
          id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          email: string;
          full_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          full_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      theses: {
        Row: {
          created_at: string;
          extraction: Json | null;
          fields: Json;
          fund_id: string | null;
          id: string;
          raw_thesis: string;
          status: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          extraction?: Json | null;
          fields?: Json;
          fund_id?: string | null;
          id?: string;
          raw_thesis?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          extraction?: Json | null;
          fields?: Json;
          fund_id?: string | null;
          id?: string;
          raw_thesis?: string;
          status?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "theses_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "theses_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "theses_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_invitation: {
        Args: { p_token: string };
        Returns: {
          created_at: string;
          fund_id: string;
          role: Database["public"]["Enums"]["fund_role"];
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "fund_members";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_fund: {
        Args: { p_name: string };
        Returns: {
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "funds";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      ensure_my_mailbox: {
        Args: never;
        Returns: {
          created_at: string;
          fund_id: string | null;
          id: string;
          localpart: string;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "mailboxes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      get_fund_mailbox: {
        Args: { p_fund_id: string };
        Returns: {
          created_at: string;
          fund_id: string | null;
          id: string;
          localpart: string;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "mailboxes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      get_invitation: {
        Args: { p_token: string };
        Returns: {
          expires_at: string;
          fund_id: string;
          fund_name: string;
          invited_by_name: string;
          is_valid: boolean;
          role: Database["public"]["Enums"]["fund_role"];
          status: Database["public"]["Enums"]["invitation_status"];
        }[];
      };
      greatest_fund_role: {
        Args: {
          a: Database["public"]["Enums"]["fund_role"];
          b: Database["public"]["Enums"]["fund_role"];
        };
        Returns: Database["public"]["Enums"]["fund_role"];
      };
    };
    Enums: {
      fund_role: "viewer" | "member" | "admin";
      invitation_status: "pending" | "accepted" | "revoked";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      fund_role: ["viewer", "member", "admin"],
      invitation_status: ["pending", "accepted", "revoked"],
    },
  },
} as const;
