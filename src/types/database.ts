export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      event_contracts: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          description: string | null;
          line_items: Json;
          subtotal: number;
          status: Database["public"]["Enums"]["event_contract_status"];
          pandadoc_document_id: string | null;
          pandadoc_template_id: string | null;
          pandadoc_status: string | null;
          pandadoc_url: string | null;
          pandadoc_shared_link: string | null;
          recipient_name: string | null;
          recipient_email: string | null;
          grand_total: number | null;
          sent_at: string | null;
          viewed_at: string | null;
          completed_at: string | null;
          signed_actions_applied_at: string | null;
          signed_actions_pending: string[];
          signed_actions_attempts: number;
          signed_actions_running_until: string | null;
          pay_by_check_at: string | null;
          manual_payment_kind: string | null;
          pay_by_check_by: string | null;
          rooms_booked_at: string | null;
          signed_pdf_bucket: string | null;
          signed_pdf_path: string | null;
          last_error: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          revision: number;
          revised_at: string | null;
          revised_by: string | null;
          review_notes: string | null;
          rejected_at: string | null;
          rejected_by: string | null;
          rejection_notified_at: string | null;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          description?: string | null;
          line_items?: Json;
          subtotal?: number;
          status?: Database["public"]["Enums"]["event_contract_status"];
          pandadoc_document_id?: string | null;
          pandadoc_template_id?: string | null;
          pandadoc_status?: string | null;
          pandadoc_url?: string | null;
          pandadoc_shared_link?: string | null;
          recipient_name?: string | null;
          recipient_email?: string | null;
          grand_total?: number | null;
          sent_at?: string | null;
          viewed_at?: string | null;
          completed_at?: string | null;
          signed_actions_applied_at?: string | null;
          signed_actions_pending?: string[];
          signed_actions_attempts?: number;
          signed_actions_running_until?: string | null;
          pay_by_check_at?: string | null;
          manual_payment_kind?: string | null;
          pay_by_check_by?: string | null;
          rooms_booked_at?: string | null;
          signed_pdf_bucket?: string | null;
          signed_pdf_path?: string | null;
          last_error?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          revision?: number;
          revised_at?: string | null;
          revised_by?: string | null;
          review_notes?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          rejection_notified_at?: string | null;
        };
        Update: {
          id?: string;
          event_id?: string;
          name?: string;
          description?: string | null;
          line_items?: Json;
          subtotal?: number;
          status?: Database["public"]["Enums"]["event_contract_status"];
          pandadoc_document_id?: string | null;
          pandadoc_template_id?: string | null;
          pandadoc_status?: string | null;
          pandadoc_url?: string | null;
          pandadoc_shared_link?: string | null;
          recipient_name?: string | null;
          recipient_email?: string | null;
          grand_total?: number | null;
          sent_at?: string | null;
          viewed_at?: string | null;
          completed_at?: string | null;
          signed_actions_applied_at?: string | null;
          signed_actions_pending?: string[];
          signed_actions_attempts?: number;
          signed_actions_running_until?: string | null;
          pay_by_check_at?: string | null;
          manual_payment_kind?: string | null;
          pay_by_check_by?: string | null;
          rooms_booked_at?: string | null;
          signed_pdf_bucket?: string | null;
          signed_pdf_path?: string | null;
          last_error?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          revision?: number;
          revised_at?: string | null;
          revised_by?: string | null;
          review_notes?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          rejection_notified_at?: string | null;
        };
        Relationships: [];
      };
      events: {
        Row: {
          id: string;
          ghl_location_id: string;
          ghl_event_record_id: string | null;
          ghl_contact_id: string | null;
          ghl_opportunity_id: string | null;
          status: Database["public"]["Enums"]["portal_event_status"];
          client_portal_token_hash: string | null;
          client_portal_url: string | null;
          public_expires_at: string | null;
          expired_at: string | null;
          launched_at: string | null;
          first_viewed_at: string | null;
          last_viewed_at: string | null;
          view_count: number;
          last_synced_at: string | null;
          last_sync_status:
            Database["public"]["Enums"]["integration_status"] | null;
          last_sync_error: string | null;
          ghl_snapshot: Json;
          inquiry_source: "form" | "phone" | "salesforce";
          sf_opportunity_id: string | null;
          expedited: boolean;
          portal_hidden_cards: string[];
          meal_plan: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ghl_location_id: string;
          ghl_event_record_id?: string | null;
          ghl_contact_id?: string | null;
          ghl_opportunity_id?: string | null;
          status?: Database["public"]["Enums"]["portal_event_status"];
          client_portal_token_hash?: string | null;
          client_portal_url?: string | null;
          public_expires_at?: string | null;
          expired_at?: string | null;
          launched_at?: string | null;
          first_viewed_at?: string | null;
          last_viewed_at?: string | null;
          view_count?: number;
          last_synced_at?: string | null;
          last_sync_status?:
            Database["public"]["Enums"]["integration_status"] | null;
          last_sync_error?: string | null;
          ghl_snapshot?: Json;
          inquiry_source?: "form" | "phone" | "salesforce";
          sf_opportunity_id?: string | null;
          expedited?: boolean;
          portal_hidden_cards?: string[];
          meal_plan?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["events"]["Insert"]>;
        Relationships: [];
      };
      checklist_templates: {
        Row: {
          id: string;
          name: string;
          event_type: string | null;
          description: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          event_type?: string | null;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["checklist_templates"]["Insert"]
        >;
        Relationships: [];
      };
      checklist_template_items: {
        Row: {
          id: string;
          template_id: string;
          title: string;
          description: string | null;
          item_type: string;
          required: boolean;
          client_visible: boolean;
          client_completable: boolean;
          completion_mode: string;
          due_offset_days: number | null;
          sort_order: number;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          template_id: string;
          title: string;
          description?: string | null;
          item_type: string;
          required?: boolean;
          client_visible?: boolean;
          client_completable?: boolean;
          completion_mode?: string;
          due_offset_days?: number | null;
          sort_order?: number;
          metadata?: Json;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["checklist_template_items"]["Insert"]
        >;
        Relationships: [];
      };
      event_checklist_items: {
        Row: {
          id: string;
          event_id: string;
          source_template_item_id: string | null;
          title: string;
          description: string | null;
          item_type: string;
          required: boolean;
          client_visible: boolean;
          client_completable: boolean;
          completion_mode: string;
          status: Database["public"]["Enums"]["checklist_item_status"];
          due_offset_days: number | null;
          due_date_override: string | null;
          completed_at: string | null;
          completed_by: string | null;
          sort_order: number;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          source_template_item_id?: string | null;
          title: string;
          description?: string | null;
          item_type: string;
          required?: boolean;
          client_visible?: boolean;
          client_completable?: boolean;
          completion_mode: string;
          status?: Database["public"]["Enums"]["checklist_item_status"];
          due_offset_days?: number | null;
          due_date_override?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          sort_order?: number;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_checklist_items"]["Insert"]
        >;
        Relationships: [];
      };
      vendors: {
        Row: {
          id: string;
          event_id: string;
          vendor_type: string | null;
          company_name: string | null;
          contact_name: string | null;
          email: string | null;
          phone: string | null;
          notes: string | null;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          vendor_type?: string | null;
          company_name?: string | null;
          contact_name?: string | null;
          email?: string | null;
          phone?: string | null;
          notes?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["vendors"]["Insert"]>;
        Relationships: [];
      };
      uploads: {
        Row: {
          id: string;
          event_id: string;
          vendor_id: string | null;
          checklist_item_id: string | null;
          file_name: string;
          file_mime_type: string;
          file_size_bytes: number;
          storage_bucket: string;
          storage_path: string;
          status: Database["public"]["Enums"]["upload_status"];
          uploaded_by: string;
          uploaded_at: string;
          metadata: Json;
        };
        Insert: {
          id?: string;
          event_id: string;
          vendor_id?: string | null;
          checklist_item_id?: string | null;
          file_name: string;
          file_mime_type: string;
          file_size_bytes: number;
          storage_bucket: string;
          storage_path: string;
          status?: Database["public"]["Enums"]["upload_status"];
          uploaded_by?: string;
          uploaded_at?: string;
          metadata?: Json;
        };
        Update: Partial<Database["public"]["Tables"]["uploads"]["Insert"]>;
        Relationships: [];
      };
      rooms: {
        Row: {
          id: string;
          name: string;
          color: string;
          description: string | null;
          capacity: number | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          color: string;
          description?: string | null;
          capacity?: number | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["rooms"]["Insert"]>;
        Relationships: [];
      };
      coordinators: {
        Row: {
          id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["coordinators"]["Insert"]>;
        Relationships: [];
      };
      reservations: {
        Row: {
          id: string;
          room_id: string;
          title: string;
          status: Database["public"]["Enums"]["reservation_status"];
          start_datetime: string;
          end_datetime: string;
          notes: string | null;
          client_name: string | null;
          salesperson_name: string | null;
          coordinator_id: string | null;
          coordinator_name: string | null;
          event_id: string | null;
          source: Database["public"]["Enums"]["reservation_source"];
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          room_id: string;
          title: string;
          status?: Database["public"]["Enums"]["reservation_status"];
          start_datetime: string;
          end_datetime: string;
          notes?: string | null;
          client_name?: string | null;
          salesperson_name?: string | null;
          coordinator_id?: string | null;
          coordinator_name?: string | null;
          event_id?: string | null;
          source?: Database["public"]["Enums"]["reservation_source"];
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["reservations"]["Insert"]>;
        Relationships: [];
      };
      event_schedule_groups: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          size: number | null;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          size?: number | null;
          sort_order?: number;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_schedule_groups"]["Insert"]
        >;
        Relationships: [];
      };
      event_schedule_blocks: {
        Row: {
          id: string;
          event_id: string;
          group_id: string | null;
          label: string;
          start_minutes: number;
          end_minutes: number;
          color: Database["public"]["Enums"]["schedule_block_color"];
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          group_id?: string | null;
          label: string;
          start_minutes: number;
          end_minutes: number;
          color?: Database["public"]["Enums"]["schedule_block_color"];
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_schedule_blocks"]["Insert"]
        >;
        Relationships: [];
      };
      event_schedule_items: {
        Row: {
          id: string;
          event_id: string;
          title: string;
          description: string;
          note_html: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          title: string;
          description?: string;
          note_html?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_schedule_items"]["Insert"]
        >;
        Relationships: [];
      };
      schedule_template_items: {
        Row: {
          id: string;
          title: string;
          description: string;
          note_html: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          description?: string;
          note_html?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["schedule_template_items"]["Insert"]
        >;
        Relationships: [];
      };
      follow_up_pauses: {
        Row: {
          id: string;
          ghl_contact_id: string;
          ghl_opportunity_id: string | null;
          contact_name: string | null;
          paused_by: string | null;
          reason: string | null;
          paused_at: string;
          resumed_at: string | null;
          resumed_by: string | null;
          resumed_reason: string | null;
        };
        Insert: {
          id?: string;
          ghl_contact_id: string;
          ghl_opportunity_id?: string | null;
          contact_name?: string | null;
          paused_by?: string | null;
          reason?: string | null;
          paused_at?: string;
          resumed_at?: string | null;
          resumed_by?: string | null;
          resumed_reason?: string | null;
        };
        Update: Partial<
          Database["public"]["Tables"]["follow_up_pauses"]["Insert"]
        >;
        Relationships: [];
      };
      ghl_contact_badges: {
        Row: {
          ghl_contact_id: string;
          note_count: number;
          open_task_count: number;
          refreshed_at: string;
        };
        Insert: {
          ghl_contact_id: string;
          note_count?: number;
          open_task_count?: number;
          refreshed_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["ghl_contact_badges"]["Insert"]
        >;
        Relationships: [];
      };
      company_merges: {
        Row: {
          from_key: string;
          into_key: string;
          merged_by: string | null;
          created_at: string;
        };
        Insert: {
          from_key: string;
          into_key: string;
          merged_by?: string | null;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["company_merges"]["Insert"]
        >;
        Relationships: [];
      };
      rate_limit_counters: {
        Row: {
          bucket: string;
          window_start: string;
          hits: number;
        };
        Insert: {
          bucket: string;
          window_start?: string;
          hits?: number;
        };
        Update: Partial<
          Database["public"]["Tables"]["rate_limit_counters"]["Insert"]
        >;
        Relationships: [];
      };
      ghl_contact_replies: {
        Row: {
          ghl_contact_id: string;
          last_inbound_at: string;
          seen_at: string | null;
        };
        Insert: {
          ghl_contact_id: string;
          last_inbound_at?: string;
          seen_at?: string | null;
        };
        Update: Partial<
          Database["public"]["Tables"]["ghl_contact_replies"]["Insert"]
        >;
        Relationships: [];
      };
      calendar_dates: {
        Row: {
          id: string;
          title: string;
          kind: "blackout" | "notice";
          start_date: string;
          end_date: string;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          kind?: "blackout" | "notice";
          start_date: string;
          end_date: string;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["calendar_dates"]["Insert"]
        >;
        Relationships: [];
      };
      coordinator_colors: {
        Row: {
          ghl_user_id: string;
          color: string;
          created_at: string;
        };
        Insert: {
          ghl_user_id: string;
          color: string;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["coordinator_colors"]["Insert"]
        >;
        Relationships: [];
      };
      event_step_marks: {
        Row: {
          event_id: string;
          step_key: string;
          status: "done" | "na";
          marked_by: string | null;
          marked_at: string;
        };
        Insert: {
          event_id: string;
          step_key: string;
          status: "done" | "na";
          marked_by?: string | null;
          marked_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_step_marks"]["Insert"]
        >;
        Relationships: [];
      };
      ghl_conversation_activity: {
        Row: {
          ghl_contact_id: string;
          ghl_conversation_id: string | null;
          last_message_at: string | null;
          last_manual_at: string | null;
          last_human_at: string | null;
          last_human_direction: "inbound" | "outbound" | null;
          last_automated_at: string | null;
          needs_check: boolean;
          checked_at: string | null;
          updated_at: string;
        };
        Insert: {
          ghl_contact_id: string;
          ghl_conversation_id?: string | null;
          last_message_at?: string | null;
          last_manual_at?: string | null;
          last_human_at?: string | null;
          last_human_direction?: "inbound" | "outbound" | null;
          last_automated_at?: string | null;
          needs_check?: boolean;
          checked_at?: string | null;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["ghl_conversation_activity"]["Insert"]
        >;
        Relationships: [];
      };
      checklist_template_sections: {
        Row: {
          id: string;
          title: string;
          content_html: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          content_html?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["checklist_template_sections"]["Insert"]
        >;
        Relationships: [];
      };
      event_checklist_sections: {
        Row: {
          id: string;
          event_id: string;
          title: string;
          content_html: string;
          status: Database["public"]["Enums"]["checklist_section_status"];
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          title: string;
          content_html?: string;
          status?: Database["public"]["Enums"]["checklist_section_status"];
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["event_checklist_sections"]["Insert"]
        >;
        Relationships: [];
      };
      event_notes: {
        Row: {
          id: string;
          event_id: string;
          title: string;
          content: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          title: string;
          content?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["event_notes"]["Insert"]>;
        Relationships: [];
      };
      integration_logs: {
        Row: {
          id: string;
          direction: Database["public"]["Enums"]["integration_direction"];
          event_type: string;
          ghl_location_id: string | null;
          ghl_event_record_id: string | null;
          portal_event_id: string | null;
          status: Database["public"]["Enums"]["integration_status"];
          message: string;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          direction: Database["public"]["Enums"]["integration_direction"];
          event_type: string;
          ghl_location_id?: string | null;
          ghl_event_record_id?: string | null;
          portal_event_id?: string | null;
          status: Database["public"]["Enums"]["integration_status"];
          message: string;
          details?: Json;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["integration_logs"]["Insert"]
        >;
        Relationships: [];
      };
      sf_contacts: {
        Row: {
          sf_id: string;
          first_name: string | null;
          last_name: string | null;
          email: string | null;
          phone: string | null;
          title: string | null;
          account_id: string | null;
          account_name: string | null;
          mailing_street: string | null;
          mailing_city: string | null;
          mailing_state: string | null;
          mailing_postal_code: string | null;
          mailing_country: string | null;
          lead_source: string | null;
          description: string | null;
          owner_id: string | null;
          owner_name: string | null;
          sf_created_at: string | null;
          sf_modified_at: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at: string;
          pulled_at: string;
          push_status: Database["public"]["Enums"]["sf_push_status"];
          ghl_contact_id: string | null;
          ghl_payload: Json | null;
          pushed_at: string | null;
          pushed_hash: string | null;
          push_error: string | null;
          excluded_reason: string | null;
        };
        Insert: {
          sf_id: string;
          first_name?: string | null;
          last_name?: string | null;
          email?: string | null;
          phone?: string | null;
          title?: string | null;
          account_id?: string | null;
          account_name?: string | null;
          mailing_street?: string | null;
          mailing_city?: string | null;
          mailing_state?: string | null;
          mailing_postal_code?: string | null;
          mailing_country?: string | null;
          lead_source?: string | null;
          description?: string | null;
          owner_id?: string | null;
          owner_name?: string | null;
          sf_created_at?: string | null;
          sf_modified_at?: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at?: string;
          pulled_at?: string;
          push_status?: Database["public"]["Enums"]["sf_push_status"];
          ghl_contact_id?: string | null;
          ghl_payload?: Json | null;
          pushed_at?: string | null;
          pushed_hash?: string | null;
          push_error?: string | null;
          excluded_reason?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["sf_contacts"]["Insert"]>;
        Relationships: [];
      };
      sf_accounts: {
        Row: {
          sf_id: string;
          name: string | null;
          type: string | null;
          phone: string | null;
          website: string | null;
          industry: string | null;
          account_source: string | null;
          billing_street: string | null;
          billing_city: string | null;
          billing_state: string | null;
          billing_postal_code: string | null;
          billing_country: string | null;
          description: string | null;
          owner_id: string | null;
          owner_name: string | null;
          number_of_booked_opportunities: number | null;
          last_booking_date: string | null;
          sf_created_at: string | null;
          sf_modified_at: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at: string;
          pulled_at: string;
        };
        Insert: {
          sf_id: string;
          name?: string | null;
          type?: string | null;
          phone?: string | null;
          website?: string | null;
          industry?: string | null;
          account_source?: string | null;
          billing_street?: string | null;
          billing_city?: string | null;
          billing_state?: string | null;
          billing_postal_code?: string | null;
          billing_country?: string | null;
          description?: string | null;
          owner_id?: string | null;
          owner_name?: string | null;
          number_of_booked_opportunities?: number | null;
          last_booking_date?: string | null;
          sf_created_at?: string | null;
          sf_modified_at?: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at?: string;
          pulled_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["sf_accounts"]["Insert"]>;
        Relationships: [];
      };
      sf_opportunities: {
        Row: {
          sf_id: string;
          name: string | null;
          account_id: string | null;
          contact_id: string | null;
          stage_name: string | null;
          amount: number | null;
          total_amount: number | null;
          close_date: string | null;
          event_date: string | null;
          head_count: number | null;
          opportunity_type: string | null;
          lead_source: string | null;
          is_closed: boolean | null;
          is_won: boolean | null;
          owner_id: string | null;
          owner_name: string | null;
          sf_created_at: string | null;
          sf_modified_at: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at: string;
          pulled_at: string;
        };
        Insert: {
          sf_id: string;
          name?: string | null;
          account_id?: string | null;
          contact_id?: string | null;
          stage_name?: string | null;
          amount?: number | null;
          total_amount?: number | null;
          close_date?: string | null;
          event_date?: string | null;
          head_count?: number | null;
          opportunity_type?: string | null;
          lead_source?: string | null;
          is_closed?: boolean | null;
          is_won?: boolean | null;
          owner_id?: string | null;
          owner_name?: string | null;
          sf_created_at?: string | null;
          sf_modified_at?: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at?: string;
          pulled_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["sf_opportunities"]["Insert"]
        >;
        Relationships: [];
      };
      sf_pandadoc_documents: {
        Row: {
          sf_id: string;
          name: string | null;
          opportunity_id: string | null;
          account_id: string | null;
          pandadoc_uuid: string | null;
          status: string | null;
          template_name: string | null;
          total: number | null;
          date_sent: string | null;
          date_completed: string | null;
          is_deleted: boolean | null;
          sf_created_at: string | null;
          sf_modified_at: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at: string;
          pulled_at: string;
        };
        Insert: {
          sf_id: string;
          name?: string | null;
          opportunity_id?: string | null;
          account_id?: string | null;
          pandadoc_uuid?: string | null;
          status?: string | null;
          template_name?: string | null;
          total?: number | null;
          date_sent?: string | null;
          date_completed?: string | null;
          is_deleted?: boolean | null;
          sf_created_at?: string | null;
          sf_modified_at?: string | null;
          raw: Json;
          content_hash: string;
          first_pulled_at?: string;
          pulled_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["sf_pandadoc_documents"]["Insert"]
        >;
        Relationships: [];
      };
      sf_pull_runs: {
        Row: {
          id: string;
          started_at: string;
          finished_at: string | null;
          watermark: string | null;
          records_seen: number;
          records_upserted: number;
          mode: "full" | "incremental";
          sf_object: Database["public"]["Enums"]["sf_pull_object"];
          error: string | null;
        };
        Insert: {
          id?: string;
          started_at?: string;
          finished_at?: string | null;
          watermark?: string | null;
          records_seen?: number;
          records_upserted?: number;
          mode: "full" | "incremental";
          sf_object?: Database["public"]["Enums"]["sf_pull_object"];
          error?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["sf_pull_runs"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: {
      sf_contact_duplicates: {
        Row: Database["public"]["Tables"]["sf_contacts"]["Row"];
        Relationships: [];
      };
      sf_company_directory: {
        Row: {
          sf_id: string;
          name: string | null;
          type: string | null;
          owner_name: string | null;
          billing_city: string | null;
          billing_state: string | null;
          phone: string | null;
          website: string | null;
          contact_count: number;
          opportunity_count: number;
          won_count: number;
          upcoming_booked_count: number;
          last_event_date: string | null;
          next_event_date: string | null;
          has_name_dupes: boolean;
        };
        Relationships: [];
      };
      // Companies page list: Salesforce accounts plus GHL-only companies
      // (migration 20261208100000_company_directory_ghl).
      company_directory: {
        Row: {
          source: "salesforce" | "ghl";
          id: string;
          name: string | null;
          type: string | null;
          owner_name: string | null;
          billing_city: string | null;
          billing_state: string | null;
          contact_count: number;
          won_count: number;
          upcoming_booked_count: number;
          last_event_date: string | null;
          next_event_date: string | null;
          has_name_dupes: boolean;
          ghl_inquiry_count: number;
          latest_inquiry_at: string | null;
          name_key: string | null;
        };
        Relationships: [];
      };
      company_ghl_inquiries: {
        Row: {
          event_id: string;
          name_key: string;
          entered_key: string | null;
          matched_by: "name" | "merge" | "domain";
          company_name: string | null;
          event_name: string | null;
          event_date: string | null;
          ghl_contact_id: string | null;
          contact_name: string | null;
          contact_email: string | null;
          email_domain: string | null;
          coordinator_name: string | null;
          booked: boolean;
          created_at: string;
        };
        Relationships: [];
      };
      company_email_domains: {
        Row: {
          name_key: string;
          email_domain: string;
          people: number;
        };
        Relationships: [];
      };
    };
    Functions: {
      business_email_domain: {
        Args: { email: string | null };
        Returns: string | null;
      };
      company_name_key: {
        Args: { name: string | null };
        Returns: string | null;
      };
      sf_booked_business_report: {
        Args: { range_start?: string | null; range_end?: string | null };
        Returns: Json;
      };
      rate_limit_hit: {
        Args: {
          p_buckets: string[];
          p_window_seconds: number;
          p_increment?: boolean;
        };
        Returns: { bucket: string; hits: number; window_start: string }[];
      };
      rate_limit_clear: {
        Args: { p_buckets: string[] };
        Returns: undefined;
      };
    };
    Enums: {
      portal_event_status: "draft" | "launched" | "expired" | "archived";
      checklist_item_status:
        "not_completed" | "needs_review" | "completed" | "not_applicable";
      checklist_section_status: "open" | "ready_for_review" | "complete";
      upload_status: "uploaded" | "needs_review";
      reservation_status: "held" | "booked";
      reservation_source: "manual" | "ghl";
      // Text column with a check constraint, typed here as an enum for safety.
      schedule_block_color: "green" | "purple" | "yellow" | "blue" | "plain";
      integration_direction:
        | "GHL_TO_PORTAL"
        | "PORTAL_TO_GHL"
        | "PANDADOC_TO_PORTAL"
        | "PORTAL_TO_PANDADOC"
        | "SALESFORCE_TO_PORTAL";
      // Text column with a check constraint, typed here as an enum for safety.
      event_contract_status:
        | "draft"
        | "creating"
        | "approval"
        | "rejected"
        | "sent"
        | "viewed"
        | "completed"
        | "declined"
        | "voided"
        | "error";
      integration_status: "success" | "warning" | "error";
      // Text column with a check constraint, typed here as an enum for safety.
      sf_push_status: "staged" | "approved" | "excluded" | "pushed" | "error";
      // Text column with a check constraint, typed here as an enum for safety.
      sf_pull_object:
        | "contact"
        | "account"
        | "opportunity"
        | "pandadoc_document";
    };
  };
};
