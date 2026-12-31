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
      admin_bootstrap_state: {
        Row: {
          claimed_at: string
          created_user_ids: string[]
          failure_reason: string | null
          finished_at: string | null
          id: number
          status: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          created_user_ids?: string[]
          failure_reason?: string | null
          finished_at?: string | null
          id?: number
          status: string
        }
        Update: {
          claimed_at?: string
          created_user_ids?: string[]
          failure_reason?: string | null
          finished_at?: string | null
          id?: number
          status?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          entity: string
          entity_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: string
        }
        Relationships: []
      }
      backups: {
        Row: {
          backup_type: string
          created_at: string
          created_by: string | null
          created_by_email: string | null
          error_message: string | null
          id: string
          record_counts: NonNullable<Json>
          size_bytes: number
          snapshot: Json | null
          status: string
          total_records: number
          version: string
        }
        ComputedFields: never
        Insert: {
          backup_type?: string
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          error_message?: string | null
          id?: string
          record_counts?: NonNullable<Json>
          size_bytes?: number
          snapshot?: Json | null
          status?: string
          total_records?: number
          version?: string
        }
        Update: {
          backup_type?: string
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          error_message?: string | null
          id?: string
          record_counts?: NonNullable<Json>
          size_bytes?: number
          snapshot?: Json | null
          status?: string
          total_records?: number
          version?: string
        }
        Relationships: []
      }
      brands: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      invoice_deductions: {
        Row: {
          created_at: string
          id: string
          invoice_reference: string
          lines: NonNullable<Json>
          meta: NonNullable<Json>
          movement_ids: NonNullable<Json>
          reversed_at: string | null
          status: string
          total_quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invoice_reference: string
          lines?: NonNullable<Json>
          meta?: NonNullable<Json>
          movement_ids?: NonNullable<Json>
          reversed_at?: string | null
          status?: string
          total_quantity?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          invoice_reference?: string
          lines?: NonNullable<Json>
          meta?: NonNullable<Json>
          movement_ids?: NonNullable<Json>
          reversed_at?: string | null
          status?: string
          total_quantity?: number
          updated_at?: string
        }
        Relationships: []
      }
      invoice_history: {
        Row: {
          business_type: string
          id: string
          invoice_data: NonNullable<Json>
          invoice_number: string
          saved_at: string
        }
        ComputedFields: never
        Insert: {
          business_type: string
          id?: string
          invoice_data: NonNullable<Json>
          invoice_number: string
          saved_at?: string
        }
        Update: {
          business_type?: string
          id?: string
          invoice_data?: NonNullable<Json>
          invoice_number?: string
          saved_at?: string
        }
        Relationships: []
      }
      invoice_sequences: {
        Row: {
          business_type: string
          next_invoice_number: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_type: string
          next_invoice_number: number
          updated_at?: string
        }
        Update: {
          business_type?: string
          next_invoice_number?: number
          updated_at?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          account_name: string
          account_number: string
          created_at: string
          created_by: string | null
          currency: string
          customer_address: string
          customer_name: string
          customer_phone: string
          discount: number
          id: string
          invoice_date: string
          invoice_number: string
          items: NonNullable<Json>
          notes: string | null
          payment_method: string
          status: string
          subtotal: number
          tax: number
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string
          account_number?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_address?: string
          customer_name?: string
          customer_phone?: string
          discount?: number
          id?: string
          invoice_date?: string
          invoice_number: string
          items?: NonNullable<Json>
          notes?: string | null
          payment_method?: string
          status?: string
          subtotal?: number
          tax?: number
          total?: number
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_address?: string
          customer_name?: string
          customer_phone?: string
          discount?: number
          id?: string
          invoice_date?: string
          invoice_number?: string
          items?: NonNullable<Json>
          notes?: string | null
          payment_method?: string
          status?: string
          subtotal?: number
          tax?: number
          total?: number
          updated_at?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          archived_at: string | null
          brand_id: string | null
          category_id: string | null
          cost_amount: number | null
          cost_currency: string | null
          created_at: string
          created_by: string | null
          current_stock: number
          id: string
          image_url: string | null
          min_stock: number
          name: string
          note: string | null
          sku: string
          status: string
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          brand_id?: string | null
          category_id?: string | null
          cost_amount?: number | null
          cost_currency?: string | null
          created_at?: string
          created_by?: string | null
          current_stock?: number
          id?: string
          image_url?: string | null
          min_stock?: number
          name: string
          note?: string | null
          sku: string
          status?: string
          unit?: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          brand_id?: string | null
          category_id?: string | null
          cost_amount?: number | null
          cost_currency?: string | null
          created_at?: string
          created_by?: string | null
          current_stock?: number
          id?: string
          image_url?: string | null
          min_stock?: number
          name?: string
          note?: string | null
          sku?: string
          status?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_status: string
          created_at: string
          email: string
          full_name: string
          id: string
          is_active: boolean
          staff_code: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_status?: string
          created_at?: string
          email: string
          full_name?: string
          id: string
          is_active?: boolean
          staff_code?: string | null
          updated_at?: string
        }
        Update: {
          account_status?: string
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          is_active?: boolean
          staff_code?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      restore_events: {
        Row: {
          backup_id: string | null
          created_at: string
          id: string
          mode: string
          performed_by: string | null
          performed_by_email: string | null
          status: string
          summary: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          backup_id?: string | null
          created_at?: string
          id?: string
          mode?: string
          performed_by?: string | null
          performed_by_email?: string | null
          status?: string
          summary?: NonNullable<Json>
        }
        Update: {
          backup_id?: string | null
          created_at?: string
          id?: string
          mode?: string
          performed_by?: string | null
          performed_by_email?: string | null
          status?: string
          summary?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "restore_events_backup_id_fkey"
            columns: ["backup_id"]
            isOneToOne: false
            referencedRelation: "backups"
            referencedColumns: ["id"]
          },
        ]
      }
      shops: {
        Row: {
          address: string | null
          archived_at: string | null
          contact: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          note: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          archived_at?: string | null
          contact?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          note?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          archived_at?: string | null
          contact?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          note?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      stock_movements: {
        Row: {
          amount: number | null
          carry_fee: number
          carry_fee_currency: string | null
          carry_fee_note: string | null
          created_at: string
          created_by: string | null
          created_by_code: string | null
          currency: string
          customer_name: string | null
          deleted_at: string | null
          deleted_by: string | null
          direction: string
          id: string
          movement_date: string
          note: string | null
          order_fee: number
          order_fee_currency: string | null
          order_fee_note: string | null
          payment_status: string | null
          product_id: string
          quantity: number
          shop_id: string | null
          source: string
          source_reference: string | null
          supplier: string | null
          unit: string
          unit_price: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          carry_fee?: number
          carry_fee_currency?: string | null
          carry_fee_note?: string | null
          created_at?: string
          created_by?: string | null
          created_by_code?: string | null
          currency?: string
          customer_name?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          direction: string
          id?: string
          movement_date?: string
          note?: string | null
          order_fee?: number
          order_fee_currency?: string | null
          order_fee_note?: string | null
          payment_status?: string | null
          product_id: string
          quantity: number
          shop_id?: string | null
          source?: string
          source_reference?: string | null
          supplier?: string | null
          unit?: string
          unit_price?: number | null
          updated_at?: string
        }
        Update: {
          amount?: number | null
          carry_fee?: number
          carry_fee_currency?: string | null
          carry_fee_note?: string | null
          created_at?: string
          created_by?: string | null
          created_by_code?: string | null
          currency?: string
          customer_name?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          direction?: string
          id?: string
          movement_date?: string
          note?: string | null
          order_fee?: number
          order_fee_currency?: string | null
          order_fee_note?: string | null
          payment_status?: string | null
          product_id?: string
          quantity?: number
          shop_id?: string | null
          source?: string
          source_reference?: string | null
          supplier?: string | null
          unit?: string
          unit_price?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      united42_products_backup: {
        Row: {
          archived_at: string | null
          brand_id: string | null
          category_id: string | null
          cost_amount: number | null
          cost_currency: string | null
          created_at: string | null
          created_by: string | null
          current_stock: number | null
          id: string | null
          image_url: string | null
          min_stock: number | null
          name: string | null
          note: string | null
          sku: string | null
          status: string | null
          unit: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          brand_id?: string | null
          category_id?: string | null
          cost_amount?: number | null
          cost_currency?: string | null
          created_at?: string | null
          created_by?: string | null
          current_stock?: number | null
          id?: string | null
          image_url?: string | null
          min_stock?: number | null
          name?: string | null
          note?: string | null
          sku?: string | null
          status?: string | null
          unit?: string | null
          updated_at?: string | null
        }
        Update: {
          archived_at?: string | null
          brand_id?: string | null
          category_id?: string | null
          cost_amount?: number | null
          cost_currency?: string | null
          created_at?: string | null
          created_by?: string | null
          current_stock?: number | null
          id?: string | null
          image_url?: string | null
          min_stock?: number | null
          name?: string | null
          note?: string | null
          sku?: string | null
          status?: string | null
          unit?: string | null
          updated_at?: string | null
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
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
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
      admin_set_password: {
        Args: { _new_password: string; _user_id: string }
        Returns: undefined
      }
      apply_invoice_deduction: {
        Args: { _lines: Json; _meta?: Json; _reference: string }
        Returns: Json
      }
      claim_first_password: {
        Args: { _email: string; _password: string }
        Returns: boolean
      }
      get_dashboard_inventory_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_next_invoice_number: {
        Args: { _business_type: string }
        Returns: number
      }
      next_free_invoice_number: {
        Args: { p_business_type: string }
        Returns: number
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      recalc_product_stock: {
        Args: { _product_id: string }
        Returns: undefined
      }
      record_stock_in_batch: {
        Args: {
          _carry_fee: number
          _carry_fee_currency: string
          _carry_fee_note: string
          _currency: string
          _items: Json
          _movement_date: string
          _note: string
          _order_fee: number
          _order_fee_currency: string
          _order_fee_note: string
          _supplier: string
        }
        Returns: string[]
      }
      record_stock_movement: {
        Args: {
          _allow_negative?: boolean
          _carry_fee: number
          _carry_fee_currency: string
          _carry_fee_note: string
          _currency: string
          _customer_name?: string
          _direction: string
          _movement_date: string
          _note: string
          _order_fee: number
          _order_fee_currency: string
          _order_fee_note: string
          _payment_status: string
          _product_id: string
          _quantity: number
          _shop_id: string
          _supplier: string
          _unit_price: number
        }
        Returns: {
          amount: number | null
          carry_fee: number
          carry_fee_currency: string | null
          carry_fee_note: string | null
          created_at: string
          created_by: string | null
          created_by_code: string | null
          currency: string
          customer_name: string | null
          deleted_at: string | null
          deleted_by: string | null
          direction: string
          id: string
          movement_date: string
          note: string | null
          order_fee: number
          order_fee_currency: string | null
          order_fee_note: string | null
          payment_status: string | null
          product_id: string
          quantity: number
          shop_id: string | null
          source: string
          source_reference: string | null
          supplier: string | null
          unit: string
          unit_price: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "stock_movements"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_stock_out_batch: {
        Args: {
          _currency: string
          _customer_name: string
          _items: Json
          _movement_date: string
          _note: string
          _payment_status: string
          _shop_id: string
        }
        Returns: string[]
      }
      reserve_invoice_number: {
        Args: { _business_type: string }
        Returns: number
      }
      reverse_invoice_deduction: { Args: { _meta: Json; _reference: string }; Returns: Json }
      run_automatic_backup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      run_scheduled_backup_if_due: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      save_invoice_history_with_number: {
        Args: { _business_type: string; _id: string; _invoice: Json }
        Returns: {
          business_type: string
          id: string
          invoice_data: NonNullable<Json>
          invoice_number: string
          saved_at: string
        }
        SetofOptions: {
          from: "*"
          to: "invoice_history"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_account_role:
        | {
            Args: {
              _new_role: Database["public"]["Enums"]["app_role"]
              _target_is_active?: boolean
              _target_user_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              _requested_role: Database["public"]["Enums"]["app_role"]
              _target_user_id: string
            }
            Returns: Database["public"]["Enums"]["app_role"]
          }
      update_stock_movement: {
        Args: {
          _allow_negative?: boolean
          _carry_fee: number
          _carry_fee_currency: string
          _carry_fee_note: string
          _currency: string
          _customer_name: string
          _movement_date: string
          _movement_id: string
          _note: string
          _order_fee: number
          _order_fee_currency: string
          _order_fee_note: string
          _payment_status: string
          _product_id: string
          _quantity: number
          _shop_id: string
          _supplier: string
          _unit_price: number
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "staff"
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
      app_role: ["admin", "staff"],
    },
  },
} as const
