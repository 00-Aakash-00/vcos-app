export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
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
      clarity_chat_messages: {
        Row: {
          activity: Json;
          citations: Json;
          content: string | null;
          created_at: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          plan: Json | null;
          role: string;
          started_at: string | null;
          status: string;
          thread_id: string;
          tokens: number | null;
          tool_log: Json;
          updated_at: string;
        };
        Insert: {
          activity?: Json;
          citations?: Json;
          content?: string | null;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          plan?: Json | null;
          role: string;
          started_at?: string | null;
          status?: string;
          thread_id: string;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
        };
        Update: {
          activity?: Json;
          citations?: Json;
          content?: string | null;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          plan?: Json | null;
          role?: string;
          started_at?: string | null;
          status?: string;
          thread_id?: string;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clarity_chat_messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "clarity_chat_threads";
            referencedColumns: ["id"];
          },
        ];
      };
      clarity_chat_threads: {
        Row: {
          company_profile_id: string;
          created_at: string;
          created_by: string | null;
          id: string;
          last_message_at: string;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          company_profile_id: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_message_at?: string;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          company_profile_id?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          last_message_at?: string;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clarity_chat_threads_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clarity_chat_threads_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      clarity_company_wiki: {
        Row: {
          company_profile_id: string;
          created_at: string;
          markdown: string | null;
          status: string;
          summary: string | null;
          updated_at: string;
        };
        Insert: {
          company_profile_id: string;
          created_at?: string;
          markdown?: string | null;
          status?: string;
          summary?: string | null;
          updated_at?: string;
        };
        Update: {
          company_profile_id?: string;
          created_at?: string;
          markdown?: string | null;
          status?: string;
          summary?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clarity_company_wiki_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: true;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      clarity_documents: {
        Row: {
          analysis: Json | null;
          analysis_status: string;
          bucket: string;
          company_profile_id: string;
          content_length: number | null;
          content_type: string | null;
          created_at: string;
          created_by: string | null;
          doc_type: string | null;
          doc_type_source: string;
          error: string | null;
          filename: string | null;
          id: string;
          kind: string;
          markdown: string | null;
          parse_status: string;
          source: string;
          source_attachment_id: string | null;
          source_url: string | null;
          storage_path: string | null;
          structured: Json | null;
          summary: string | null;
          updated_at: string;
        };
        Insert: {
          analysis?: Json | null;
          analysis_status?: string;
          bucket?: string;
          company_profile_id: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          created_by?: string | null;
          doc_type?: string | null;
          doc_type_source?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind?: string;
          markdown?: string | null;
          parse_status?: string;
          source?: string;
          source_attachment_id?: string | null;
          source_url?: string | null;
          storage_path?: string | null;
          structured?: Json | null;
          summary?: string | null;
          updated_at?: string;
        };
        Update: {
          analysis?: Json | null;
          analysis_status?: string;
          bucket?: string;
          company_profile_id?: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          created_by?: string | null;
          doc_type?: string | null;
          doc_type_source?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind?: string;
          markdown?: string | null;
          parse_status?: string;
          source?: string;
          source_attachment_id?: string | null;
          source_url?: string | null;
          storage_path?: string | null;
          structured?: Json | null;
          summary?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "clarity_documents_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clarity_documents_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "clarity_documents_source_attachment_id_fkey";
            columns: ["source_attachment_id"];
            isOneToOne: false;
            referencedRelation: "inbound_attachments";
            referencedColumns: ["id"];
          },
        ];
      };
      company_profiles: {
        Row: {
          assigned_to: string | null;
          attachments_promoted_at: string | null;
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
          site_crawled_at: string | null;
          source: string;
          stage: string | null;
          status: string;
          updated_at: string;
          user_id: string | null;
          website: string | null;
        };
        Insert: {
          assigned_to?: string | null;
          attachments_promoted_at?: string | null;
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
          site_crawled_at?: string | null;
          source?: string;
          stage?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          website?: string | null;
        };
        Update: {
          assigned_to?: string | null;
          attachments_promoted_at?: string | null;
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
          site_crawled_at?: string | null;
          source?: string;
          stage?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "company_profiles_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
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
      dd_run_steps: {
        Row: {
          analysis: string | null;
          created_at: string;
          error: string | null;
          findings: Json;
          finished_at: string | null;
          id: string;
          run_id: string;
          started_at: string | null;
          status: string;
          summary: string | null;
          title: string | null;
          tokens: number | null;
          tool_log: Json;
          updated_at: string;
          workstream: string;
        };
        Insert: {
          analysis?: string | null;
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id: string;
          started_at?: string | null;
          status?: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
          workstream: string;
        };
        Update: {
          analysis?: string | null;
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id?: string;
          started_at?: string | null;
          status?: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
          workstream?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dd_run_steps_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "dd_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      dd_runs: {
        Row: {
          company_profile_id: string;
          config: Json;
          created_at: string;
          created_by: string | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          model: string | null;
          report: Json | null;
          stage: string | null;
          started_at: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          company_profile_id: string;
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          model?: string | null;
          report?: Json | null;
          stage?: string | null;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          company_profile_id?: string;
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          model?: string | null;
          report?: Json | null;
          stage?: string | null;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dd_runs_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "dd_runs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      deal_scores: {
        Row: {
          anti_thesis: Json;
          band: string | null;
          company_profile_id: string;
          coverage_pct: number;
          created_at: string;
          dimensions: Json;
          error: string | null;
          finished_at: string | null;
          fund_id: string | null;
          id: string;
          model: string | null;
          pass_note: string | null;
          pass_note_at: string | null;
          profile_fingerprint: string | null;
          rationale: string | null;
          rubric_version: string | null;
          score: number | null;
          started_at: string | null;
          status: string;
          summary_line: string | null;
          thesis_fingerprint: string | null;
          thesis_id: string | null;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          anti_thesis?: Json;
          band?: string | null;
          company_profile_id: string;
          coverage_pct?: number;
          created_at?: string;
          dimensions?: Json;
          error?: string | null;
          finished_at?: string | null;
          fund_id?: string | null;
          id?: string;
          model?: string | null;
          pass_note?: string | null;
          pass_note_at?: string | null;
          profile_fingerprint?: string | null;
          rationale?: string | null;
          rubric_version?: string | null;
          score?: number | null;
          started_at?: string | null;
          status?: string;
          summary_line?: string | null;
          thesis_fingerprint?: string | null;
          thesis_id?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          anti_thesis?: Json;
          band?: string | null;
          company_profile_id?: string;
          coverage_pct?: number;
          created_at?: string;
          dimensions?: Json;
          error?: string | null;
          finished_at?: string | null;
          fund_id?: string | null;
          id?: string;
          model?: string | null;
          pass_note?: string | null;
          pass_note_at?: string | null;
          profile_fingerprint?: string | null;
          rationale?: string | null;
          rubric_version?: string | null;
          score?: number | null;
          started_at?: string | null;
          status?: string;
          summary_line?: string | null;
          thesis_fingerprint?: string | null;
          thesis_id?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "deal_scores_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_scores_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_scores_thesis_id_fkey";
            columns: ["thesis_id"];
            isOneToOne: false;
            referencedRelation: "theses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_scores_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      email_verifications: {
        Row: {
          attempts: number;
          code_hash: string;
          consumed_at: string | null;
          created_at: string;
          expires_at: string;
          id: string;
          salt: string;
          user_id: string;
        };
        Insert: {
          attempts?: number;
          code_hash: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at: string;
          id?: string;
          salt: string;
          user_id: string;
        };
        Update: {
          attempts?: number;
          code_hash?: string;
          consumed_at?: string | null;
          created_at?: string;
          expires_at?: string;
          id?: string;
          salt?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "email_verifications_user_id_fkey";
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
      generated_documents: {
        Row: {
          company_profile_id: string;
          content: Json;
          created_at: string;
          created_by: string | null;
          error: string | null;
          format: string;
          id: string;
          kind: string;
          status: string;
          storage_path: string | null;
          title: string | null;
          updated_at: string;
          version: number;
        };
        Insert: {
          company_profile_id: string;
          content?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          format?: string;
          id?: string;
          kind: string;
          status?: string;
          storage_path?: string | null;
          title?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          company_profile_id?: string;
          content?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          format?: string;
          id?: string;
          kind?: string;
          status?: string;
          storage_path?: string | null;
          title?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "generated_documents_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "generated_documents_created_by_fkey";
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
          purpose: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          localpart: string;
          purpose?: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          localpart?: string;
          purpose?: string;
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
          email_verified_at: string | null;
          full_name: string | null;
          id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          email: string;
          email_verified_at?: string | null;
          full_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          email_verified_at?: string | null;
          full_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pulse_brief_pages: {
        Row: {
          brief_id: string;
          citation_audit: Json | null;
          created_at: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          markdown: string | null;
          model: string | null;
          pulse_company_id: string;
          started_at: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          brief_id: string;
          citation_audit?: Json | null;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          markdown?: string | null;
          model?: string | null;
          pulse_company_id: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          brief_id?: string;
          citation_audit?: Json | null;
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          markdown?: string | null;
          model?: string | null;
          pulse_company_id?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_brief_pages_brief_id_fkey";
            columns: ["brief_id"];
            isOneToOne: false;
            referencedRelation: "pulse_briefs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_brief_pages_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_briefs: {
        Row: {
          created_at: string;
          error: string | null;
          finished_at: string | null;
          fund_id: string | null;
          heat_list: Json;
          id: string;
          started_at: string | null;
          status: string;
          updated_at: string;
          user_id: string | null;
          week_of: string;
        };
        Insert: {
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          fund_id?: string | null;
          heat_list?: Json;
          id?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          week_of: string;
        };
        Update: {
          created_at?: string;
          error?: string | null;
          finished_at?: string | null;
          fund_id?: string | null;
          heat_list?: Json;
          id?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          week_of?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_briefs_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_briefs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_chase_drafts: {
        Row: {
          basis: Json;
          body: string;
          created_at: string;
          id: string;
          is_sent_draft: boolean;
          pulse_company_id: string;
          sent_at: string | null;
          subject: string;
        };
        Insert: {
          basis?: Json;
          body: string;
          created_at?: string;
          id?: string;
          is_sent_draft?: boolean;
          pulse_company_id: string;
          sent_at?: string | null;
          subject: string;
        };
        Update: {
          basis?: Json;
          body?: string;
          created_at?: string;
          id?: string;
          is_sent_draft?: boolean;
          pulse_company_id?: string;
          sent_at?: string | null;
          subject?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_chase_drafts_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_companies: {
        Row: {
          cadence: string;
          cadence_due_days: number;
          company_profile_id: string | null;
          created_at: string;
          domain: string | null;
          founder_emails: Json;
          fund_id: string | null;
          id: string;
          invested_at: string | null;
          last_update_at: string | null;
          name: string;
          rights_notes: string | null;
          status: string;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          cadence?: string;
          cadence_due_days?: number;
          company_profile_id?: string | null;
          created_at?: string;
          domain?: string | null;
          founder_emails?: Json;
          fund_id?: string | null;
          id?: string;
          invested_at?: string | null;
          last_update_at?: string | null;
          name: string;
          rights_notes?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          cadence?: string;
          cadence_due_days?: number;
          company_profile_id?: string | null;
          created_at?: string;
          domain?: string | null;
          founder_emails?: Json;
          fund_id?: string | null;
          id?: string;
          invested_at?: string | null;
          last_update_at?: string | null;
          name?: string;
          rights_notes?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_companies_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_companies_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_companies_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_company_state: {
        Row: {
          brief_audit_ref: Json | null;
          computed: Json | null;
          computed_at: string | null;
          ledger_fingerprint: string | null;
          pulse_company_id: string;
          updated_at: string;
        };
        Insert: {
          brief_audit_ref?: Json | null;
          computed?: Json | null;
          computed_at?: string | null;
          ledger_fingerprint?: string | null;
          pulse_company_id: string;
          updated_at?: string;
        };
        Update: {
          brief_audit_ref?: Json | null;
          computed?: Json | null;
          computed_at?: string | null;
          ledger_fingerprint?: string | null;
          pulse_company_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_company_state_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: true;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_company_wiki: {
        Row: {
          created_at: string;
          markdown: string | null;
          pulse_company_id: string;
          status: string;
          summary: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          markdown?: string | null;
          pulse_company_id: string;
          status?: string;
          summary?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          markdown?: string | null;
          pulse_company_id?: string;
          status?: string;
          summary?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_company_wiki_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: true;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_flags: {
        Row: {
          details: Json;
          fingerprint: string;
          fired_at: string;
          id: string;
          pulse_company_id: string;
          resolved_at: string | null;
          rule_key: string;
          rules_version: string | null;
          severity: string;
          status: string;
          updated_at: string;
        };
        Insert: {
          details?: Json;
          fingerprint: string;
          fired_at?: string;
          id?: string;
          pulse_company_id: string;
          resolved_at?: string | null;
          rule_key: string;
          rules_version?: string | null;
          severity: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          details?: Json;
          fingerprint?: string;
          fired_at?: string;
          id?: string;
          pulse_company_id?: string;
          resolved_at?: string | null;
          rule_key?: string;
          rules_version?: string | null;
          severity?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_flags_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_ledger: {
        Row: {
          as_of: string;
          entered_at: string;
          entered_by: string;
          id: string;
          metric_key: string;
          observation_id: string | null;
          pulse_company_id: string;
          supersedes_entry_id: string | null;
          unit: string;
          value: number;
        };
        Insert: {
          as_of: string;
          entered_at?: string;
          entered_by: string;
          id?: string;
          metric_key: string;
          observation_id?: string | null;
          pulse_company_id: string;
          supersedes_entry_id?: string | null;
          unit: string;
          value: number;
        };
        Update: {
          as_of?: string;
          entered_at?: string;
          entered_by?: string;
          id?: string;
          metric_key?: string;
          observation_id?: string | null;
          pulse_company_id?: string;
          supersedes_entry_id?: string | null;
          unit?: string;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_ledger_observation_id_fkey";
            columns: ["observation_id"];
            isOneToOne: false;
            referencedRelation: "pulse_observations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_ledger_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_ledger_supersedes_entry_id_fkey";
            columns: ["supersedes_entry_id"];
            isOneToOne: false;
            referencedRelation: "pulse_ledger";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_metric_aliases: {
        Row: {
          alias_norm: string;
          created_at: string;
          fund_id: string | null;
          id: string;
          metric_key: string;
          pulse_company_id: string | null;
          taught_by: string | null;
          user_id: string | null;
        };
        Insert: {
          alias_norm: string;
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          metric_key: string;
          pulse_company_id?: string | null;
          taught_by?: string | null;
          user_id?: string | null;
        };
        Update: {
          alias_norm?: string;
          created_at?: string;
          fund_id?: string | null;
          id?: string;
          metric_key?: string;
          pulse_company_id?: string | null;
          taught_by?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_metric_aliases_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_metric_aliases_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_metric_aliases_taught_by_fkey";
            columns: ["taught_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_metric_aliases_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_metrics: {
        Row: {
          aliases: Json;
          created_at: string;
          delta_review_threshold: number;
          direction: string;
          fund_id: string | null;
          id: string;
          key: string;
          kind: string;
          label: string;
          retired_at: string | null;
          status: string;
          unit: string;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          aliases?: Json;
          created_at?: string;
          delta_review_threshold?: number;
          direction?: string;
          fund_id?: string | null;
          id?: string;
          key: string;
          kind?: string;
          label: string;
          retired_at?: string | null;
          status?: string;
          unit: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          aliases?: Json;
          created_at?: string;
          delta_review_threshold?: number;
          direction?: string;
          fund_id?: string | null;
          id?: string;
          key?: string;
          kind?: string;
          label?: string;
          retired_at?: string | null;
          status?: string;
          unit?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_metrics_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_metrics_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_observations: {
        Row: {
          as_of: string | null;
          confidence: number | null;
          created_at: string;
          evidence: string | null;
          fund_id: string | null;
          grain: string | null;
          id: string;
          metric_key: string;
          needs_review: boolean;
          period_end: string | null;
          period_start: string | null;
          period_status: string;
          pulse_company_id: string;
          review_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          source_ref: string | null;
          status: string;
          unit: string | null;
          update_id: string;
          updated_at: string;
          user_id: string | null;
          value: number | null;
          votes: Json;
        };
        Insert: {
          as_of?: string | null;
          confidence?: number | null;
          created_at?: string;
          evidence?: string | null;
          fund_id?: string | null;
          grain?: string | null;
          id?: string;
          metric_key: string;
          needs_review?: boolean;
          period_end?: string | null;
          period_start?: string | null;
          period_status?: string;
          pulse_company_id: string;
          review_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          source_ref?: string | null;
          status?: string;
          unit?: string | null;
          update_id: string;
          updated_at?: string;
          user_id?: string | null;
          value?: number | null;
          votes?: Json;
        };
        Update: {
          as_of?: string | null;
          confidence?: number | null;
          created_at?: string;
          evidence?: string | null;
          fund_id?: string | null;
          grain?: string | null;
          id?: string;
          metric_key?: string;
          needs_review?: boolean;
          period_end?: string | null;
          period_start?: string | null;
          period_status?: string;
          pulse_company_id?: string;
          review_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          source_ref?: string | null;
          status?: string;
          unit?: string | null;
          update_id?: string;
          updated_at?: string;
          user_id?: string | null;
          value?: number | null;
          votes?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_observations_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_observations_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_observations_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_observations_update_id_fkey";
            columns: ["update_id"];
            isOneToOne: false;
            referencedRelation: "pulse_updates";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_observations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_update_files: {
        Row: {
          bucket: string;
          content_fingerprint: string;
          content_length: number | null;
          content_type: string | null;
          created_at: string;
          error: string | null;
          filename: string | null;
          id: string;
          markdown: string | null;
          parse_job_id: string | null;
          parse_status: string;
          storage_path: string | null;
          structured: Json | null;
          update_id: string;
        };
        Insert: {
          bucket?: string;
          content_fingerprint: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          markdown?: string | null;
          parse_job_id?: string | null;
          parse_status?: string;
          storage_path?: string | null;
          structured?: Json | null;
          update_id: string;
        };
        Update: {
          bucket?: string;
          content_fingerprint?: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          markdown?: string | null;
          parse_job_id?: string | null;
          parse_status?: string;
          storage_path?: string | null;
          structured?: Json | null;
          update_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_update_files_update_id_fkey";
            columns: ["update_id"];
            isOneToOne: false;
            referencedRelation: "pulse_updates";
            referencedColumns: ["id"];
          },
        ];
      };
      pulse_updates: {
        Row: {
          as_of: string | null;
          body_text: string | null;
          content_fingerprint: string;
          created_at: string;
          error: string | null;
          extraction: Json | null;
          extraction_attempt_count: number;
          finished_at: string | null;
          fund_id: string | null;
          id: string;
          message_id: string | null;
          metrics_snapshot_version: string | null;
          pulse_company_id: string | null;
          sender_email: string | null;
          sender_name: string | null;
          sightings: Json;
          source: string;
          started_at: string | null;
          status: string;
          subject: string | null;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          as_of?: string | null;
          body_text?: string | null;
          content_fingerprint: string;
          created_at?: string;
          error?: string | null;
          extraction?: Json | null;
          extraction_attempt_count?: number;
          finished_at?: string | null;
          fund_id?: string | null;
          id?: string;
          message_id?: string | null;
          metrics_snapshot_version?: string | null;
          pulse_company_id?: string | null;
          sender_email?: string | null;
          sender_name?: string | null;
          sightings?: Json;
          source?: string;
          started_at?: string | null;
          status?: string;
          subject?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          as_of?: string | null;
          body_text?: string | null;
          content_fingerprint?: string;
          created_at?: string;
          error?: string | null;
          extraction?: Json | null;
          extraction_attempt_count?: number;
          finished_at?: string | null;
          fund_id?: string | null;
          id?: string;
          message_id?: string | null;
          metrics_snapshot_version?: string | null;
          pulse_company_id?: string | null;
          sender_email?: string | null;
          sender_name?: string | null;
          sightings?: Json;
          source?: string;
          started_at?: string | null;
          status?: string;
          subject?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "pulse_updates_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_updates_message_id_fkey";
            columns: ["message_id"];
            isOneToOne: false;
            referencedRelation: "inbound_messages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_updates_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "pulse_updates_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_discrepancies: {
        Row: {
          code: string;
          computed_usd: number | null;
          created_at: string;
          delta_usd: number | null;
          detail: string | null;
          id: string;
          lp_id: string | null;
          resolution_note: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          run_id: string;
          statement_usd: number | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          code: string;
          computed_usd?: number | null;
          created_at?: string;
          delta_usd?: number | null;
          detail?: string | null;
          id?: string;
          lp_id?: string | null;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          run_id: string;
          statement_usd?: number | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          code?: string;
          computed_usd?: number | null;
          created_at?: string;
          delta_usd?: number | null;
          detail?: string | null;
          id?: string;
          lp_id?: string | null;
          resolution_note?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          run_id?: string;
          statement_usd?: number | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_discrepancies_lp_id_fkey";
            columns: ["lp_id"];
            isOneToOne: false;
            referencedRelation: "qc_lps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_discrepancies_resolved_by_fkey";
            columns: ["resolved_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_discrepancies_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "qc_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_documents: {
        Row: {
          content_fingerprint: string;
          content_length: number | null;
          content_type: string | null;
          created_at: string;
          error: string | null;
          filename: string | null;
          id: string;
          kind: string;
          lp_id: string | null;
          markdown: string | null;
          parse_job_id: string | null;
          parse_status: string;
          period_end: string | null;
          qc_fund_id: string;
          storage_path: string | null;
          updated_at: string;
          uploaded_by: string | null;
        };
        Insert: {
          content_fingerprint: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind: string;
          lp_id?: string | null;
          markdown?: string | null;
          parse_job_id?: string | null;
          parse_status?: string;
          period_end?: string | null;
          qc_fund_id: string;
          storage_path?: string | null;
          updated_at?: string;
          uploaded_by?: string | null;
        };
        Update: {
          content_fingerprint?: string;
          content_length?: number | null;
          content_type?: string | null;
          created_at?: string;
          error?: string | null;
          filename?: string | null;
          id?: string;
          kind?: string;
          lp_id?: string | null;
          markdown?: string | null;
          parse_job_id?: string | null;
          parse_status?: string;
          period_end?: string | null;
          qc_fund_id?: string;
          storage_path?: string | null;
          updated_at?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "qc_documents_lp_id_fkey";
            columns: ["lp_id"];
            isOneToOne: false;
            referencedRelation: "qc_lps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_documents_qc_fund_id_fkey";
            columns: ["qc_fund_id"];
            isOneToOne: false;
            referencedRelation: "qc_funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_documents_uploaded_by_fkey";
            columns: ["uploaded_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_funds: {
        Row: {
          admin_name: string | null;
          created_at: string;
          currency: string;
          final_close_date: string | null;
          first_close_date: string;
          fund_id: string | null;
          gp_entity_name: string | null;
          id: string;
          investment_period_end: string | null;
          name: string;
          status: string;
          style_notes: Json;
          updated_at: string;
          user_id: string | null;
          vintage_year: number | null;
        };
        Insert: {
          admin_name?: string | null;
          created_at?: string;
          currency?: string;
          final_close_date?: string | null;
          first_close_date: string;
          fund_id?: string | null;
          gp_entity_name?: string | null;
          id?: string;
          investment_period_end?: string | null;
          name: string;
          status?: string;
          style_notes?: Json;
          updated_at?: string;
          user_id?: string | null;
          vintage_year?: number | null;
        };
        Update: {
          admin_name?: string | null;
          created_at?: string;
          currency?: string;
          final_close_date?: string | null;
          first_close_date?: string;
          fund_id?: string | null;
          gp_entity_name?: string | null;
          id?: string;
          investment_period_end?: string | null;
          name?: string;
          status?: string;
          style_notes?: Json;
          updated_at?: string;
          user_id?: string | null;
          vintage_year?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "qc_funds_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_funds_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_letters: {
        Row: {
          citation_audit: Json | null;
          created_at: string;
          draft_markdown: string | null;
          edited_markdown: string | null;
          exported_at: string | null;
          generated_document_id: string | null;
          id: string;
          numeral_audit: Json | null;
          run_id: string;
          skeptic: Json | null;
          status: string;
          updated_at: string;
          used_template: boolean;
        };
        Insert: {
          citation_audit?: Json | null;
          created_at?: string;
          draft_markdown?: string | null;
          edited_markdown?: string | null;
          exported_at?: string | null;
          generated_document_id?: string | null;
          id?: string;
          numeral_audit?: Json | null;
          run_id: string;
          skeptic?: Json | null;
          status?: string;
          updated_at?: string;
          used_template?: boolean;
        };
        Update: {
          citation_audit?: Json | null;
          created_at?: string;
          draft_markdown?: string | null;
          edited_markdown?: string | null;
          exported_at?: string | null;
          generated_document_id?: string | null;
          id?: string;
          numeral_audit?: Json | null;
          run_id?: string;
          skeptic?: Json | null;
          status?: string;
          updated_at?: string;
          used_template?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "qc_letters_generated_document_id_fkey";
            columns: ["generated_document_id"];
            isOneToOne: false;
            referencedRelation: "generated_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_letters_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: true;
            referencedRelation: "qc_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_lp_flows: {
        Row: {
          amount_usd: number;
          call_number: number | null;
          content_fingerprint: string | null;
          created_at: string;
          created_by: string | null;
          flow_date: string;
          id: string;
          kind: string;
          lp_id: string;
          memo: string | null;
          source: string;
        };
        Insert: {
          amount_usd: number;
          call_number?: number | null;
          content_fingerprint?: string | null;
          created_at?: string;
          created_by?: string | null;
          flow_date: string;
          id?: string;
          kind: string;
          lp_id: string;
          memo?: string | null;
          source?: string;
        };
        Update: {
          amount_usd?: number;
          call_number?: number | null;
          content_fingerprint?: string | null;
          created_at?: string;
          created_by?: string | null;
          flow_date?: string;
          id?: string;
          kind?: string;
          lp_id?: string;
          memo?: string | null;
          source?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_lp_flows_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_lp_flows_lp_id_fkey";
            columns: ["lp_id"];
            isOneToOne: false;
            referencedRelation: "qc_lps";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_lps: {
        Row: {
          commitment_date: string | null;
          committed_usd: number;
          created_at: string;
          email: string | null;
          id: string;
          kind: string;
          name: string;
          notes: string | null;
          qc_fund_id: string;
          updated_at: string;
        };
        Insert: {
          commitment_date?: string | null;
          committed_usd: number;
          created_at?: string;
          email?: string | null;
          id?: string;
          kind?: string;
          name: string;
          notes?: string | null;
          qc_fund_id: string;
          updated_at?: string;
        };
        Update: {
          commitment_date?: string | null;
          committed_usd?: number;
          created_at?: string;
          email?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          notes?: string | null;
          qc_fund_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_lps_qc_fund_id_fkey";
            columns: ["qc_fund_id"];
            isOneToOne: false;
            referencedRelation: "qc_funds";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_marks: {
        Row: {
          basis: string | null;
          carried_forward: boolean;
          created_at: string;
          entered_by: string;
          id: string;
          note: string | null;
          period_end: string;
          position_id: string;
          superseded: boolean;
          supersedes_mark_id: string | null;
          value_usd: number;
        };
        Insert: {
          basis?: string | null;
          carried_forward?: boolean;
          created_at?: string;
          entered_by: string;
          id?: string;
          note?: string | null;
          period_end: string;
          position_id: string;
          superseded?: boolean;
          supersedes_mark_id?: string | null;
          value_usd: number;
        };
        Update: {
          basis?: string | null;
          carried_forward?: boolean;
          created_at?: string;
          entered_by?: string;
          id?: string;
          note?: string | null;
          period_end?: string;
          position_id?: string;
          superseded?: boolean;
          supersedes_mark_id?: string | null;
          value_usd?: number;
        };
        Relationships: [
          {
            foreignKeyName: "qc_marks_entered_by_fkey";
            columns: ["entered_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_marks_position_id_fkey";
            columns: ["position_id"];
            isOneToOne: false;
            referencedRelation: "qc_positions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_marks_supersedes_mark_id_fkey";
            columns: ["supersedes_mark_id"];
            isOneToOne: false;
            referencedRelation: "qc_marks";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_position_events: {
        Row: {
          amount_usd: number;
          cost_relieved_usd: number | null;
          created_at: string;
          created_by: string | null;
          event_date: string;
          id: string;
          kind: string;
          memo: string | null;
          position_id: string;
        };
        Insert: {
          amount_usd: number;
          cost_relieved_usd?: number | null;
          created_at?: string;
          created_by?: string | null;
          event_date: string;
          id?: string;
          kind: string;
          memo?: string | null;
          position_id: string;
        };
        Update: {
          amount_usd?: number;
          cost_relieved_usd?: number | null;
          created_at?: string;
          created_by?: string | null;
          event_date?: string;
          id?: string;
          kind?: string;
          memo?: string | null;
          position_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_position_events_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_position_events_position_id_fkey";
            columns: ["position_id"];
            isOneToOne: false;
            referencedRelation: "qc_positions";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_positions: {
        Row: {
          company_profile_id: string | null;
          created_at: string;
          id: string;
          name: string;
          pulse_company_id: string | null;
          qc_fund_id: string;
          security: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          company_profile_id?: string | null;
          created_at?: string;
          id?: string;
          name: string;
          pulse_company_id?: string | null;
          qc_fund_id: string;
          security?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          company_profile_id?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          pulse_company_id?: string | null;
          qc_fund_id?: string;
          security?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_positions_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_positions_pulse_company_id_fkey";
            columns: ["pulse_company_id"];
            isOneToOne: false;
            referencedRelation: "pulse_companies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_positions_qc_fund_id_fkey";
            columns: ["qc_fund_id"];
            isOneToOne: false;
            referencedRelation: "qc_funds";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_run_steps: {
        Row: {
          created_at: string;
          error: string | null;
          findings: Json;
          finished_at: string | null;
          id: string;
          run_id: string;
          started_at: string | null;
          status: string;
          step: string;
          summary: string | null;
          title: string | null;
          tokens: number | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id: string;
          started_at?: string | null;
          status?: string;
          step: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id?: string;
          started_at?: string | null;
          status?: string;
          step?: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_run_steps_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "qc_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_runs: {
        Row: {
          attempt_count: number;
          config: Json;
          created_at: string;
          created_by: string | null;
          document_id: string | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          inputs_fingerprint: string | null;
          kind: string;
          model: string | null;
          period_end: string | null;
          qc_fund_id: string;
          report: Json | null;
          started_at: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          attempt_count?: number;
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          document_id?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          inputs_fingerprint?: string | null;
          kind: string;
          model?: string | null;
          period_end?: string | null;
          qc_fund_id: string;
          report?: Json | null;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          attempt_count?: number;
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          document_id?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          inputs_fingerprint?: string | null;
          kind?: string;
          model?: string | null;
          period_end?: string | null;
          qc_fund_id?: string;
          report?: Json | null;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "qc_runs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_runs_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "qc_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_runs_qc_fund_id_fkey";
            columns: ["qc_fund_id"];
            isOneToOne: false;
            referencedRelation: "qc_funds";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_statement_lines: {
        Row: {
          created_at: string;
          document_id: string;
          evidence: string | null;
          field: string;
          grounded: boolean;
          id: string;
          label_raw: string | null;
          lp_id: string | null;
          lp_name_raw: string | null;
          needs_review: boolean;
          period_end: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          value_usd: number;
        };
        Insert: {
          created_at?: string;
          document_id: string;
          evidence?: string | null;
          field: string;
          grounded?: boolean;
          id?: string;
          label_raw?: string | null;
          lp_id?: string | null;
          lp_name_raw?: string | null;
          needs_review?: boolean;
          period_end: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          value_usd: number;
        };
        Update: {
          created_at?: string;
          document_id?: string;
          evidence?: string | null;
          field?: string;
          grounded?: boolean;
          id?: string;
          label_raw?: string | null;
          lp_id?: string | null;
          lp_name_raw?: string | null;
          needs_review?: boolean;
          period_end?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          value_usd?: number;
        };
        Relationships: [
          {
            foreignKeyName: "qc_statement_lines_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "qc_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_statement_lines_lp_id_fkey";
            columns: ["lp_id"];
            isOneToOne: false;
            referencedRelation: "qc_lps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_statement_lines_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_tear_sheets: {
        Row: {
          citation_audit: Json | null;
          created_at: string;
          error: string | null;
          findings: Json | null;
          finished_at: string | null;
          id: string;
          model: string | null;
          numeral_audit: Json | null;
          position_id: string;
          prose_markdown: string | null;
          run_id: string;
          started_at: string | null;
          status: string;
          updated_at: string;
          used_template: boolean;
        };
        Insert: {
          citation_audit?: Json | null;
          created_at?: string;
          error?: string | null;
          findings?: Json | null;
          finished_at?: string | null;
          id?: string;
          model?: string | null;
          numeral_audit?: Json | null;
          position_id: string;
          prose_markdown?: string | null;
          run_id: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          used_template?: boolean;
        };
        Update: {
          citation_audit?: Json | null;
          created_at?: string;
          error?: string | null;
          findings?: Json | null;
          finished_at?: string | null;
          id?: string;
          model?: string | null;
          numeral_audit?: Json | null;
          position_id?: string;
          prose_markdown?: string | null;
          run_id?: string;
          started_at?: string | null;
          status?: string;
          updated_at?: string;
          used_template?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "qc_tear_sheets_position_id_fkey";
            columns: ["position_id"];
            isOneToOne: false;
            referencedRelation: "qc_positions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_tear_sheets_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "qc_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      qc_terms: {
        Row: {
          cell: Json;
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          id: string;
          lp_id: string | null;
          needs_review: boolean;
          normalized: Json | null;
          norms_version: string | null;
          pass_count: number | null;
          qc_fund_id: string;
          review_reason: string | null;
          severity: string;
          source_document_id: string | null;
          status: string;
          term_key: string;
          updated_at: string;
          vote_count: number | null;
        };
        Insert: {
          cell: Json;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          id?: string;
          lp_id?: string | null;
          needs_review?: boolean;
          normalized?: Json | null;
          norms_version?: string | null;
          pass_count?: number | null;
          qc_fund_id: string;
          review_reason?: string | null;
          severity?: string;
          source_document_id?: string | null;
          status?: string;
          term_key: string;
          updated_at?: string;
          vote_count?: number | null;
        };
        Update: {
          cell?: Json;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          id?: string;
          lp_id?: string | null;
          needs_review?: boolean;
          normalized?: Json | null;
          norms_version?: string | null;
          pass_count?: number | null;
          qc_fund_id?: string;
          review_reason?: string | null;
          severity?: string;
          source_document_id?: string | null;
          status?: string;
          term_key?: string;
          updated_at?: string;
          vote_count?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "qc_terms_confirmed_by_fkey";
            columns: ["confirmed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_terms_lp_id_fkey";
            columns: ["lp_id"];
            isOneToOne: false;
            referencedRelation: "qc_lps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_terms_qc_fund_id_fkey";
            columns: ["qc_fund_id"];
            isOneToOne: false;
            referencedRelation: "qc_funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "qc_terms_source_document_id_fkey";
            columns: ["source_document_id"];
            isOneToOne: false;
            referencedRelation: "qc_documents";
            referencedColumns: ["id"];
          },
        ];
      };
      term_sheet_clauses: {
        Row: {
          cell: Json;
          clause_group: string;
          clause_key: string;
          created_at: string;
          explanation: string | null;
          id: string;
          needs_review: boolean;
          normalized: Json | null;
          rationale: string | null;
          severity: string;
          term_sheet_id: string;
          updated_at: string;
          walk_away: boolean;
        };
        Insert: {
          cell?: Json;
          clause_group: string;
          clause_key: string;
          created_at?: string;
          explanation?: string | null;
          id?: string;
          needs_review?: boolean;
          normalized?: Json | null;
          rationale?: string | null;
          severity?: string;
          term_sheet_id: string;
          updated_at?: string;
          walk_away?: boolean;
        };
        Update: {
          cell?: Json;
          clause_group?: string;
          clause_key?: string;
          created_at?: string;
          explanation?: string | null;
          id?: string;
          needs_review?: boolean;
          normalized?: Json | null;
          rationale?: string | null;
          severity?: string;
          term_sheet_id?: string;
          updated_at?: string;
          walk_away?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "term_sheet_clauses_term_sheet_id_fkey";
            columns: ["term_sheet_id"];
            isOneToOne: false;
            referencedRelation: "term_sheets";
            referencedColumns: ["id"];
          },
        ];
      };
      term_sheets: {
        Row: {
          clarity_document_id: string | null;
          company_profile_id: string | null;
          counter_to_term_sheet_id: string | null;
          created_at: string;
          created_by: string | null;
          document_markdown: string | null;
          error: string | null;
          fund_id: string | null;
          generated_document_id: string | null;
          id: string;
          injection_detected: boolean;
          norms_version: string | null;
          parse_job_id: string | null;
          side: string;
          source: string;
          status: string;
          storage_path: string | null;
          summary: Json;
          title: string | null;
          updated_at: string;
          user_id: string | null;
        };
        Insert: {
          clarity_document_id?: string | null;
          company_profile_id?: string | null;
          counter_to_term_sheet_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          document_markdown?: string | null;
          error?: string | null;
          fund_id?: string | null;
          generated_document_id?: string | null;
          id?: string;
          injection_detected?: boolean;
          norms_version?: string | null;
          parse_job_id?: string | null;
          side?: string;
          source?: string;
          status?: string;
          storage_path?: string | null;
          summary?: Json;
          title?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          clarity_document_id?: string | null;
          company_profile_id?: string | null;
          counter_to_term_sheet_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          document_markdown?: string | null;
          error?: string | null;
          fund_id?: string | null;
          generated_document_id?: string | null;
          id?: string;
          injection_detected?: boolean;
          norms_version?: string | null;
          parse_job_id?: string | null;
          side?: string;
          source?: string;
          status?: string;
          storage_path?: string | null;
          summary?: Json;
          title?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "term_sheets_clarity_document_id_fkey";
            columns: ["clarity_document_id"];
            isOneToOne: false;
            referencedRelation: "clarity_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_counter_to_term_sheet_id_fkey";
            columns: ["counter_to_term_sheet_id"];
            isOneToOne: false;
            referencedRelation: "term_sheets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_fund_id_fkey";
            columns: ["fund_id"];
            isOneToOne: false;
            referencedRelation: "funds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_generated_document_id_fkey";
            columns: ["generated_document_id"];
            isOneToOne: false;
            referencedRelation: "generated_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_sheets_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      term_simulations: {
        Row: {
          created_at: string;
          created_by: string | null;
          error: string | null;
          id: string;
          inputs: Json;
          kind: string;
          narrative_templates: Json;
          outputs: Json;
          term_sheet_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          id?: string;
          inputs?: Json;
          kind: string;
          narrative_templates?: Json;
          outputs?: Json;
          term_sheet_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          id?: string;
          inputs?: Json;
          kind?: string;
          narrative_templates?: Json;
          outputs?: Json;
          term_sheet_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "term_simulations_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "term_simulations_term_sheet_id_fkey";
            columns: ["term_sheet_id"];
            isOneToOne: false;
            referencedRelation: "term_sheets";
            referencedColumns: ["id"];
          },
        ];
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
      ts_run_steps: {
        Row: {
          created_at: string;
          error: string | null;
          findings: Json;
          finished_at: string | null;
          id: string;
          run_id: string;
          started_at: string | null;
          status: string;
          step: string;
          summary: string | null;
          title: string | null;
          tokens: number | null;
          tool_log: Json;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id: string;
          started_at?: string | null;
          status?: string;
          step: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          error?: string | null;
          findings?: Json;
          finished_at?: string | null;
          id?: string;
          run_id?: string;
          started_at?: string | null;
          status?: string;
          step?: string;
          summary?: string | null;
          title?: string | null;
          tokens?: number | null;
          tool_log?: Json;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ts_run_steps_run_id_fkey";
            columns: ["run_id"];
            isOneToOne: false;
            referencedRelation: "ts_runs";
            referencedColumns: ["id"];
          },
        ];
      };
      ts_runs: {
        Row: {
          config: Json;
          created_at: string;
          created_by: string | null;
          error: string | null;
          finished_at: string | null;
          id: string;
          kind: string;
          model: string | null;
          report: Json | null;
          started_at: string | null;
          status: string;
          term_sheet_id: string;
          updated_at: string;
        };
        Insert: {
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          kind: string;
          model?: string | null;
          report?: Json | null;
          started_at?: string | null;
          status?: string;
          term_sheet_id: string;
          updated_at?: string;
        };
        Update: {
          config?: Json;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          model?: string | null;
          report?: Json | null;
          started_at?: string | null;
          status?: string;
          term_sheet_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ts_runs_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ts_runs_term_sheet_id_fkey";
            columns: ["term_sheet_id"];
            isOneToOne: false;
            referencedRelation: "term_sheets";
            referencedColumns: ["id"];
          },
        ];
      };
      valuations: {
        Row: {
          company_profile_id: string;
          created_at: string;
          created_by: string | null;
          error: string | null;
          id: string;
          inputs: Json;
          method: string;
          outputs: Json;
          stage: string | null;
          updated_at: string;
        };
        Insert: {
          company_profile_id: string;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          id?: string;
          inputs?: Json;
          method: string;
          outputs?: Json;
          stage?: string | null;
          updated_at?: string;
        };
        Update: {
          company_profile_id?: string;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          id?: string;
          inputs?: Json;
          method?: string;
          outputs?: Json;
          stage?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "valuations_company_profile_id_fkey";
            columns: ["company_profile_id"];
            isOneToOne: false;
            referencedRelation: "company_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "valuations_created_by_fkey";
            columns: ["created_by"];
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
      charge_verification_attempt: {
        Args: { p_id: string; p_max: number };
        Returns: number;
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
          purpose: string;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "mailboxes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      ensure_my_updates_mailbox: {
        Args: never;
        Returns: {
          created_at: string;
          fund_id: string | null;
          id: string;
          localpart: string;
          purpose: string;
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
          purpose: string;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "mailboxes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      get_fund_updates_mailbox: {
        Args: { p_fund_id: string };
        Returns: {
          created_at: string;
          fund_id: string | null;
          id: string;
          localpart: string;
          purpose: string;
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      fund_role: ["viewer", "member", "admin"],
      invitation_status: ["pending", "accepted", "revoked"],
    },
  },
} as const;
