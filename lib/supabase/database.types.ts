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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          actor_id: string | null
          body: string
          code: string | null
          created_at: string
          deal_id: string | null
          extra: NonNullable<Json>
          id: string
          kind: string
          lead_id: string | null
          occurred_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          body?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          extra?: NonNullable<Json>
          id?: string
          kind?: string
          lead_id?: string | null
          occurred_at?: string
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          body?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          extra?: NonNullable<Json>
          id?: string
          kind?: string
          lead_id?: string | null
          occurred_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ads: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          extra: NonNullable<Json>
          id: string
          name: string
          platform: string
          source: string
          spend: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          name: string
          platform: string
          source?: string
          spend?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          name?: string
          platform?: string
          source?: string
          spend?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          code: string | null
          entity: string | null
          entity_id: string | null
          extra: NonNullable<Json>
          id: number
          occurred_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          code?: string | null
          entity?: string | null
          entity_id?: string | null
          extra?: NonNullable<Json>
          id?: never
          occurred_at?: string
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          code?: string | null
          entity?: string | null
          entity_id?: string | null
          extra?: NonNullable<Json>
          id?: never
          occurred_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_runs: {
        Row: {
          code: string | null
          context: NonNullable<Json>
          created_at: string
          detail: string
          extra: NonNullable<Json>
          id: string
          ran_at: string
          retried_at: string | null
          status: string
          target: string
          workflow_key: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          context?: NonNullable<Json>
          created_at?: string
          detail?: string
          extra?: NonNullable<Json>
          id?: string
          ran_at?: string
          retried_at?: string | null
          status: string
          target?: string
          workflow_key: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          context?: NonNullable<Json>
          created_at?: string
          detail?: string
          extra?: NonNullable<Json>
          id?: string
          ran_at?: string
          retried_at?: string | null
          status?: string
          target?: string
          workflow_key?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          all_day: boolean
          created_at: string
          deal_id: string | null
          ends_at: string | null
          id: string
          lead_id: string | null
          notes: string
          owner_id: string | null
          starts_at: string
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          all_day?: boolean
          created_at?: string
          deal_id?: string | null
          ends_at?: string | null
          id?: string
          lead_id?: string | null
          notes?: string
          owner_id?: string | null
          starts_at: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          all_day?: boolean
          created_at?: string
          deal_id?: string | null
          ends_at?: string | null
          id?: string
          lead_id?: string | null
          notes?: string
          owner_id?: string | null
          starts_at?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      calls: {
        Row: {
          business: string
          by_member: string | null
          called_at: string
          caller_id: string
          code: string | null
          created_at: string
          deal_id: string | null
          disposition: string
          duration_sec: number
          extra: NonNullable<Json>
          id: string
          lead_id: string | null
          name: string
          notes: string
          outcome: string
          phone: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          business?: string
          by_member?: string | null
          called_at?: string
          caller_id?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          disposition?: string
          duration_sec?: number
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          name?: string
          notes?: string
          outcome?: string
          phone?: string
          workspace_id: string
        }
        Update: {
          business?: string
          by_member?: string | null
          called_at?: string
          caller_id?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          disposition?: string
          duration_sec?: number
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          name?: string
          notes?: string
          outcome?: string
          phone?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_by_member_fkey"
            columns: ["by_member"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          channel: string
          code: string | null
          created_at: string
          details: NonNullable<Json>
          extra: NonNullable<Json>
          id: string
          name: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          channel?: string
          code?: string | null
          created_at?: string
          details?: NonNullable<Json>
          extra?: NonNullable<Json>
          id?: string
          name: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          channel?: string
          code?: string | null
          created_at?: string
          details?: NonNullable<Json>
          extra?: NonNullable<Json>
          id?: string
          name?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          code: string | null
          company: string
          created_at: string
          email: string
          extra: NonNullable<Json>
          id: string
          kind: string
          name: string
          notes: string
          phone: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          company?: string
          created_at?: string
          email?: string
          extra?: NonNullable<Json>
          id?: string
          kind?: string
          name: string
          notes?: string
          phone?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          company?: string
          created_at?: string
          email?: string
          extra?: NonNullable<Json>
          id?: string
          kind?: string
          name?: string
          notes?: string
          phone?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          code: string | null
          created_at: string
          deal_id: string | null
          extra: NonNullable<Json>
          id: string
          lead_id: string | null
          name: string
          phone: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          deal_id?: string | null
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          name?: string
          phone?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          deal_id?: string | null
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          name?: string
          phone?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deals: {
        Row: {
          agent_name: string
          amount: number
          avg_daily_balance: number | null
          business: string
          city: string
          code: string
          contact_email: string
          contact_name: string
          contact_phone: string
          contact_title: string
          created_at: string
          external_ref: string
          extra: NonNullable<Json>
          fico: number | null
          financials_confirmed: boolean
          id: string
          industry: string
          lead_id: string | null
          merchant_id: string | null
          monthly_deposits: number | null
          monthly_revenue: number | null
          nsf_count: number | null
          owner_id: string | null
          positions: number | null
          product: string
          source: string
          source_raw: string
          stage: string
          state: string
          tib_months: number | null
          updated_at: string
          use_of_funds: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          agent_name?: string
          amount?: number
          avg_daily_balance?: number | null
          business: string
          city?: string
          code: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          contact_title?: string
          created_at?: string
          external_ref?: string
          extra?: NonNullable<Json>
          fico?: number | null
          financials_confirmed?: boolean
          id?: string
          industry?: string
          lead_id?: string | null
          merchant_id?: string | null
          monthly_deposits?: number | null
          monthly_revenue?: number | null
          nsf_count?: number | null
          owner_id?: string | null
          positions?: number | null
          product?: string
          source?: string
          source_raw?: string
          stage?: string
          state?: string
          tib_months?: number | null
          updated_at?: string
          use_of_funds?: string
          workspace_id: string
        }
        Update: {
          agent_name?: string
          amount?: number
          avg_daily_balance?: number | null
          business?: string
          city?: string
          code?: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          contact_title?: string
          created_at?: string
          external_ref?: string
          extra?: NonNullable<Json>
          fico?: number | null
          financials_confirmed?: boolean
          id?: string
          industry?: string
          lead_id?: string | null
          merchant_id?: string | null
          monthly_deposits?: number | null
          monthly_revenue?: number | null
          nsf_count?: number | null
          owner_id?: string | null
          positions?: number | null
          product?: string
          source?: string
          source_raw?: string
          stage?: string
          state?: string
          tib_months?: number | null
          updated_at?: string
          use_of_funds?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deals_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deals_workspace_id_stage_fkey"
            columns: ["workspace_id", "stage"]
            isOneToOne: false
            referencedRelation: "pipeline_stages"
            referencedColumns: ["workspace_id", "key"]
          },
        ]
      }
      do_not_call: {
        Row: {
          created_at: string
          phone: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          phone: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          phone?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "do_not_call_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          code: string | null
          created_at: string
          deal_id: string
          doc_key: string
          extra: NonNullable<Json>
          extracted: Json | null
          file_name: string | null
          id: string
          mime_type: string | null
          received: boolean
          size_bytes: number | null
          storage_path: string | null
          updated_at: string
          uploaded_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          deal_id: string
          doc_key: string
          extra?: NonNullable<Json>
          extracted?: Json | null
          file_name?: string | null
          id?: string
          mime_type?: string | null
          received?: boolean
          size_bytes?: number | null
          storage_path?: string | null
          updated_at?: string
          uploaded_by?: string | null
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          deal_id?: string
          doc_key?: string
          extra?: NonNullable<Json>
          extracted?: Json | null
          file_name?: string | null
          id?: string
          mime_type?: string | null
          received?: boolean
          size_bytes?: number | null
          storage_path?: string | null
          updated_at?: string
          uploaded_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "documents_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      eligibility_rules: {
        Row: {
          code: string | null
          created_at: string
          enabled: boolean
          extra: NonNullable<Json>
          field: string
          id: string
          name: string
          op: string
          outcome: string
          product: string
          updated_at: string
          value: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          enabled?: boolean
          extra?: NonNullable<Json>
          field: string
          id?: string
          name: string
          op: string
          outcome: string
          product?: string
          updated_at?: string
          value?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          enabled?: boolean
          extra?: NonNullable<Json>
          field?: string
          id?: string
          name?: string
          op?: string
          outcome?: string
          product?: string
          updated_at?: string
          value?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eligibility_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      email_suggestions: {
        Row: {
          created_at: string
          deal_id: string | null
          decided_at: string | null
          decided_by: string | null
          email_from: string
          email_subject: string
          gmail_message_id: string | null
          id: string
          kind: string
          lead_id: string | null
          payload: NonNullable<Json>
          source_code: string
          status: string
          summary: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deal_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          email_from?: string
          email_subject?: string
          gmail_message_id?: string | null
          id?: string
          kind: string
          lead_id?: string | null
          payload?: NonNullable<Json>
          source_code: string
          status?: string
          summary?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          deal_id?: string | null
          decided_at?: string | null
          decided_by?: string | null
          email_from?: string
          email_subject?: string
          gmail_message_id?: string | null
          id?: string
          kind?: string
          lead_id?: string | null
          payload?: NonNullable<Json>
          source_code?: string
          status?: string
          summary?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_suggestions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_suggestions_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_suggestions_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_suggestions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      fundings: {
        Row: {
          amount: number
          code: string | null
          commission: number | null
          commission_paid: boolean
          created_at: string
          deal_id: string
          extra: NonNullable<Json>
          funded_at: string
          id: string
          lender_id: string | null
          offer_id: string | null
          points: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          code?: string | null
          commission?: never
          commission_paid?: boolean
          created_at?: string
          deal_id: string
          extra?: NonNullable<Json>
          funded_at?: string
          id?: string
          lender_id?: string | null
          offer_id?: string | null
          points?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amount?: number
          code?: string | null
          commission?: never
          commission_paid?: boolean
          created_at?: string
          deal_id?: string
          extra?: NonNullable<Json>
          funded_at?: string
          id?: string
          lender_id?: string | null
          offer_id?: string | null
          points?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fundings_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: true
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fundings_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "lenders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fundings_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fundings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      google_connections: {
        Row: {
          created_at: string
          gmail_last_sync_at: string | null
          gmail_result: NonNullable<Json>
          google_email: string
          refresh_token_enc: string
          scopes: string[]
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          gmail_last_sync_at?: string | null
          gmail_result?: NonNullable<Json>
          google_email?: string
          refresh_token_enc: string
          scopes?: string[]
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          gmail_last_sync_at?: string | null
          gmail_result?: NonNullable<Json>
          google_email?: string
          refresh_token_enc?: string
          scopes?: string[]
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      intake_items: {
        Row: {
          body: string
          code: string | null
          created_at: string
          deal_id: string | null
          doc_key: string | null
          extra: NonNullable<Json>
          file_names: string[]
          from_email: string
          from_name: string
          gmail_message_id: string | null
          id: string
          kind: string
          received_at: string
          status: string
          subject: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          doc_key?: string | null
          extra?: NonNullable<Json>
          file_names?: string[]
          from_email?: string
          from_name?: string
          gmail_message_id?: string | null
          id?: string
          kind?: string
          received_at?: string
          status?: string
          subject?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          code?: string | null
          created_at?: string
          deal_id?: string | null
          doc_key?: string | null
          extra?: NonNullable<Json>
          file_names?: string[]
          from_email?: string
          from_name?: string
          gmail_message_id?: string | null
          id?: string
          kind?: string
          received_at?: string
          status?: string
          subject?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "intake_items_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intake_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      integrations: {
        Row: {
          config: NonNullable<Json>
          connected: boolean
          created_at: string
          key: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          connected?: boolean
          created_at?: string
          key: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          config?: NonNullable<Json>
          connected?: boolean
          created_at?: string
          key?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "integrations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          id: string
          invited_by: string | null
          member_id: string | null
          role: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          member_id?: string | null
          role?: string
          workspace_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          member_id?: string | null
          role?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      jotform_submissions: {
        Row: {
          answers: NonNullable<Json>
          business: string
          contact_name: string
          created_at: string
          deal_id: string | null
          email: string
          files: NonNullable<Json>
          form_id: string
          form_title: string
          id: string
          phone: string
          result: Json | null
          status: string
          submission_id: string
          submitted_at: string
          updated_at: string
          via: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          business?: string
          contact_name?: string
          created_at?: string
          deal_id?: string | null
          email?: string
          files?: NonNullable<Json>
          form_id: string
          form_title?: string
          id?: string
          phone?: string
          result?: Json | null
          status?: string
          submission_id: string
          submitted_at: string
          updated_at?: string
          via?: string
          workspace_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          business?: string
          contact_name?: string
          created_at?: string
          deal_id?: string | null
          email?: string
          files?: NonNullable<Json>
          form_id?: string
          form_title?: string
          id?: string
          phone?: string
          result?: Json | null
          status?: string
          submission_id?: string
          submitted_at?: string
          updated_at?: string
          via?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "jotform_submissions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jotform_submissions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          amount: number
          business: string
          city: string
          code: string
          converted_deal_id: string | null
          created_at: string
          email: string
          extra: NonNullable<Json>
          id: string
          industry: string
          merchant_id: string | null
          name: string
          notes: string
          owner_id: string | null
          phone: string
          product: string | null
          source: string
          state: string
          status: string
          updated_at: string
          use_of_funds: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          business: string
          city?: string
          code: string
          converted_deal_id?: string | null
          created_at?: string
          email?: string
          extra?: NonNullable<Json>
          id?: string
          industry?: string
          merchant_id?: string | null
          name?: string
          notes?: string
          owner_id?: string | null
          phone?: string
          product?: string | null
          source?: string
          state?: string
          status?: string
          updated_at?: string
          use_of_funds?: string
          workspace_id: string
        }
        Update: {
          amount?: number
          business?: string
          city?: string
          code?: string
          converted_deal_id?: string | null
          created_at?: string
          email?: string
          extra?: NonNullable<Json>
          id?: string
          industry?: string
          merchant_id?: string | null
          name?: string
          notes?: string
          owner_id?: string | null
          phone?: string
          product?: string | null
          source?: string
          state?: string
          status?: string
          updated_at?: string
          use_of_funds?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_converted_deal_fk"
            columns: ["converted_deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_merchant_id_fkey"
            columns: ["merchant_id"]
            isOneToOne: false
            referencedRelation: "merchants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      lender_guideline_changes: {
        Row: {
          changed_by: string | null
          changes: NonNullable<Json>
          code: string | null
          created_at: string
          extra: NonNullable<Json>
          id: string
          lender_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          changes?: NonNullable<Json>
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          lender_id: string
          workspace_id: string
        }
        Update: {
          changed_by?: string | null
          changes?: NonNullable<Json>
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          lender_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lender_guideline_changes_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lender_guideline_changes_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "lenders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lender_guideline_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      lenders: {
        Row: {
          active: boolean
          code: string | null
          contact: string
          created_at: string
          email: string
          excluded_industries: string[]
          excluded_states: string[]
          extra: NonNullable<Json>
          funding_days: number | null
          id: string
          inactive_reason: string
          max_amount: number | null
          max_nsf: number | null
          max_positions: number | null
          min_adb: number | null
          min_amount: number | null
          min_deposits: number | null
          min_fico: number | null
          min_positions: number | null
          min_revenue: number | null
          min_tib: number | null
          name: string
          notes: string
          phone: string
          points: number | null
          portal: string
          products: string[]
          restricted: string
          sheet_name: string
          stage: number | null
          tiers: string[]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          contact?: string
          created_at?: string
          email?: string
          excluded_industries?: string[]
          excluded_states?: string[]
          extra?: NonNullable<Json>
          funding_days?: number | null
          id?: string
          inactive_reason?: string
          max_amount?: number | null
          max_nsf?: number | null
          max_positions?: number | null
          min_adb?: number | null
          min_amount?: number | null
          min_deposits?: number | null
          min_fico?: number | null
          min_positions?: number | null
          min_revenue?: number | null
          min_tib?: number | null
          name: string
          notes?: string
          phone?: string
          points?: number | null
          portal?: string
          products?: string[]
          restricted?: string
          sheet_name?: string
          stage?: number | null
          tiers?: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string | null
          contact?: string
          created_at?: string
          email?: string
          excluded_industries?: string[]
          excluded_states?: string[]
          extra?: NonNullable<Json>
          funding_days?: number | null
          id?: string
          inactive_reason?: string
          max_amount?: number | null
          max_nsf?: number | null
          max_positions?: number | null
          min_adb?: number | null
          min_amount?: number | null
          min_deposits?: number | null
          min_fico?: number | null
          min_positions?: number | null
          min_revenue?: number | null
          min_tib?: number | null
          name?: string
          notes?: string
          phone?: string
          points?: number | null
          portal?: string
          products?: string[]
          restricted?: string
          sheet_name?: string
          stage?: number | null
          tiers?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lenders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          active: boolean
          code: string | null
          color: string
          created_at: string
          email: string | null
          extra: NonNullable<Json>
          id: string
          legacy_key: string | null
          name: string
          role: string
          updated_at: string
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          color?: string
          created_at?: string
          email?: string | null
          extra?: NonNullable<Json>
          id?: string
          legacy_key?: string | null
          name: string
          role?: string
          updated_at?: string
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string | null
          color?: string
          created_at?: string
          email?: string | null
          extra?: NonNullable<Json>
          id?: string
          legacy_key?: string | null
          name?: string
          role?: string
          updated_at?: string
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      merchants: {
        Row: {
          business: string
          city: string
          contact_name: string
          contact_title: string
          created_at: string
          email: string
          id: string
          industry: string
          phone: string
          state: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          business: string
          city?: string
          contact_name?: string
          contact_title?: string
          created_at?: string
          email?: string
          id?: string
          industry?: string
          phone?: string
          state?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          business?: string
          city?: string
          contact_name?: string
          contact_title?: string
          created_at?: string
          email?: string
          id?: string
          industry?: string
          phone?: string
          state?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          channel: string
          conversation_id: string
          created_at: string
          direction: string
          id: string
          sent_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          channel?: string
          conversation_id: string
          created_at?: string
          direction: string
          id?: string
          sent_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          channel?: string
          conversation_id?: string
          created_at?: string
          direction?: string
          id?: string
          sent_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          id: string
          link: string
          read_at: string | null
          title: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          id?: string
          link?: string
          read_at?: string | null
          title: string
          user_id: string
          workspace_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          link?: string
          read_at?: string | null
          title?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          amount: number
          code: string | null
          created_at: string
          deal_id: string
          extra: NonNullable<Json>
          factor: number | null
          frequency: string | null
          id: string
          lender_id: string
          offered_at: string
          points: number
          status: string
          term: number | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          code?: string | null
          created_at?: string
          deal_id: string
          extra?: NonNullable<Json>
          factor?: number | null
          frequency?: string | null
          id?: string
          lender_id: string
          offered_at?: string
          points?: number
          status?: string
          term?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amount?: number
          code?: string | null
          created_at?: string
          deal_id?: string
          extra?: NonNullable<Json>
          factor?: number | null
          frequency?: string | null
          id?: string
          lender_id?: string
          offered_at?: string
          points?: number
          status?: string
          term?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "lenders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_numbers: {
        Row: {
          code: string | null
          created_at: string
          extra: NonNullable<Json>
          id: string
          is_default: boolean
          label: string
          number: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          is_default?: boolean
          label?: string
          number: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          id?: string
          is_default?: boolean
          label?: string
          number?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "phone_numbers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pipeline_stages: {
        Row: {
          code: string | null
          created_at: string
          extra: NonNullable<Json>
          key: string
          kind: string
          name: string
          position: number
          probability: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          key: string
          kind: string
          name: string
          position: number
          probability: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          key?: string
          kind?: string
          name?: string
          position?: number
          probability?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          created_at: string
          is_custom: boolean
          name: string
          position: number
          required_docs: string[]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_custom?: boolean
          name: string
          position?: number
          required_docs?: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          is_custom?: boolean
          name?: string
          position?: number
          required_docs?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          full_name?: string
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      sheet_imports: {
        Row: {
          entity: string
          entity_id: string | null
          error: string | null
          id: string
          imported_at: string
          row_hash: string | null
          row_key: string
          sheet_name: string
          spreadsheet_id: string
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          entity: string
          entity_id?: string | null
          error?: string | null
          id?: string
          imported_at?: string
          row_hash?: string | null
          row_key: string
          sheet_name?: string
          spreadsheet_id: string
          status?: string
          workspace_id: string
        }
        Update: {
          entity?: string
          entity_id?: string | null
          error?: string | null
          id?: string
          imported_at?: string
          row_hash?: string | null
          row_key?: string
          sheet_name?: string
          spreadsheet_id?: string
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sheet_imports_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_sources: {
        Row: {
          created_at: string
          header_row: number
          id: string
          kind: string
          last_import_at: string | null
          last_result: NonNullable<Json>
          mapping: NonNullable<Json>
          sheet_name: string
          spreadsheet_id: string
          spreadsheet_title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          header_row?: number
          id?: string
          kind: string
          last_import_at?: string | null
          last_result?: NonNullable<Json>
          mapping?: NonNullable<Json>
          sheet_name: string
          spreadsheet_id: string
          spreadsheet_title?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          header_row?: number
          id?: string
          kind?: string
          last_import_at?: string | null
          last_result?: NonNullable<Json>
          mapping?: NonNullable<Json>
          sheet_name?: string
          spreadsheet_id?: string
          spreadsheet_title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sheet_sources_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      submissions: {
        Row: {
          code: string | null
          created_at: string
          deal_id: string
          extra: NonNullable<Json>
          id: string
          lender_id: string
          note: string
          sheet_row: number | null
          status: string
          submitted_at: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          deal_id: string
          extra?: NonNullable<Json>
          id?: string
          lender_id: string
          note?: string
          sheet_row?: number | null
          status?: string
          submitted_at?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          deal_id?: string
          extra?: NonNullable<Json>
          id?: string
          lender_id?: string
          note?: string
          sheet_row?: number | null
          status?: string
          submitted_at?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "submissions_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "submissions_lender_id_fkey"
            columns: ["lender_id"]
            isOneToOne: false
            referencedRelation: "lenders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "submissions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          code: string | null
          created_at: string
          created_by_workflow: string | null
          deal_id: string | null
          done: boolean
          done_at: string | null
          due_date: string | null
          extra: NonNullable<Json>
          id: string
          lead_id: string | null
          owner_id: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          created_by_workflow?: string | null
          deal_id?: string | null
          done?: boolean
          done_at?: string | null
          due_date?: string | null
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          owner_id?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          code?: string | null
          created_at?: string
          created_by_workflow?: string | null
          deal_id?: string | null
          done?: boolean
          done_at?: string | null
          due_date?: string | null
          extra?: NonNullable<Json>
          id?: string
          lead_id?: string | null
          owner_id?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "deals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      webhooks: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          events: string[]
          extra: NonNullable<Json>
          id: string
          updated_at: string
          url: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          events?: string[]
          extra?: NonNullable<Json>
          id?: string
          updated_at?: string
          url: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          events?: string[]
          extra?: NonNullable<Json>
          id?: string
          updated_at?: string
          url?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhooks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          active: boolean
          code: string | null
          created_at: string
          extra: NonNullable<Json>
          key: string
          last_run_at: string | null
          run_count: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          key: string
          last_run_at?: string | null
          run_count?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string | null
          created_at?: string
          extra?: NonNullable<Json>
          key?: string
          last_run_at?: string | null
          run_count?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflows_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          clawback_days: number
          created_at: string
          default_points: number
          dial_settings: NonNullable<Json>
          id: string
          initialized_at: string | null
          legacy_state: NonNullable<Json>
          name: string
          partner_split: number
          product_settings: NonNullable<Json>
          setup_flags: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          clawback_days?: number
          created_at?: string
          default_points?: number
          dial_settings?: NonNullable<Json>
          id?: string
          initialized_at?: string | null
          legacy_state?: NonNullable<Json>
          name?: string
          partner_split?: number
          product_settings?: NonNullable<Json>
          setup_flags?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          clawback_days?: number
          created_at?: string
          default_points?: number
          dial_settings?: NonNullable<Json>
          id?: string
          initialized_at?: string | null
          legacy_state?: NonNullable<Json>
          name?: string
          partner_split?: number
          product_settings?: NonNullable<Json>
          setup_flags?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      calendar_items: {
        Row: {
          all_day: boolean | null
          deal_id: string | null
          done: boolean | null
          ends_at: string | null
          id: string | null
          kind: string | null
          lead_id: string | null
          owner_id: string | null
          starts_at: string | null
          title: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      crm_clear_uninitialized: { Args: { ws: string }; Returns: undefined }
      crm_code_floor: { Args: { ws: string }; Returns: Json }
      jotform_ingest: {
        Args: { p_row: Json; p_secret: string }
        Returns: undefined
      }
      webhook_targets: {
        Args: { ev: string }
        Returns: {
          url: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const

