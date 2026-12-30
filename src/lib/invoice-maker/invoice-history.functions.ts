import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import { normalizeHistorySavedAt } from "@/lib/invoice-maker/invoice-history-dates";
import { normalizeInvoiceNumber } from "@/lib/invoice-maker/invoice-number";
import { hasDuplicateInvoiceNumber } from "@/lib/invoice-maker/invoice-number-validation";

const businessTypeSchema = z.enum(["cargo", "liquor"]);
const businessTypeFilterSchema = z.enum(["cargo", "liquor", "all"]);
const invoiceDataSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (invoice) => typeof invoice["invoiceNumber"] === "string" && Array.isArray(invoice["items"]),
    "Invoice data is invalid",
  );
const legacyRecordSchema = z.object({
  id: z.string().uuid(),
  savedAt: z.union([z.string(), z.number()]).transform((value) => normalizeHistorySavedAt(value)),
  invoice: invoiceDataSchema,
});

async function requireInvoiceHistoryAccess(context: {
  supabase: SupabaseClient<Database>;
  userId: string;
}) {
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .in("role", ["admin", "staff"])
    .limit(1);
  if (error) throw new Error(`Could not verify invoice history access: ${error.message}`);
  if (!data?.length) throw new Error("Unauthorized: Staff or Administrator access required");
}

async function hasExistingInvoiceNumber(
  supabaseAdmin: SupabaseClient<Database>,
  businessType: z.infer<typeof businessTypeSchema>,
  invoiceNumber: string,
  excludeId?: string | null,
) {
  const normalizedNumber = normalizeInvoiceNumber(invoiceNumber);
  if (!normalizedNumber) return false;

  let query = supabaseAdmin
    .from("invoice_history")
    .select("id, business_type, invoice_number")
    .eq("business_type", businessType)
    .eq("invoice_number", normalizedNumber);
  if (excludeId) query = query.neq("id", excludeId);
  const { data, error } = await query;
  if (error) throw new Error(`Could not verify invoice number: ${error.message}`);
  return hasDuplicateInvoiceNumber(
    (data ?? []).map((record) => ({
      id: record.id,
      businessType: record.business_type as z.infer<typeof businessTypeSchema>,
      invoiceNumber: record.invoice_number,
    })),
    businessType,
    normalizedNumber,
    excludeId,
  );
}

async function saveInvoiceHistory(
  supabaseAdmin: SupabaseClient<Database>,
  businessType: z.infer<typeof businessTypeSchema>,
  id: string,
  invoice: Record<string, unknown>,
) {
  const rawInvoiceNumber = invoice["invoiceNumber"];
  if (typeof rawInvoiceNumber !== "string") throw new Error("Invoice number is invalid");
  const invoiceNumber = normalizeInvoiceNumber(rawInvoiceNumber);
  if (!invoiceNumber) throw new Error("Invoice number is required");
  if (await hasExistingInvoiceNumber(supabaseAdmin, businessType, invoiceNumber, id)) {
    throw new Error("DUPLICATE_INVOICE_NUMBER: This invoice number is already in use.");
  }

  const normalizedInvoice = { ...invoice, businessType, invoiceNumber };
  const { data: record, error } = await supabaseAdmin
    .from("invoice_history")
    .upsert(
      {
        id,
        business_type: businessType,
        invoice_number: invoiceNumber,
        invoice_data: JSON.parse(JSON.stringify(normalizedInvoice)) as NonNullable<Json>,
        saved_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    )
    .select("id, business_type, invoice_number, invoice_data, saved_at")
    .single();
  if (error?.code === "23505") {
    throw new Error("DUPLICATE_INVOICE_NUMBER: This invoice number is already in use.");
  }
  if (error) throw new Error(`Could not save invoice to shared history: ${error.message}`);
  return record;
}

export const listInvoiceHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ businessType: businessTypeFilterSchema }).parse(input))
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const records: Database["public"]["Tables"]["invoice_history"]["Row"][] = [];
    for (let offset = 0; ; offset += 1000) {
      let query = supabaseAdmin
        .from("invoice_history")
        .select("id, business_type, invoice_number, invoice_data, saved_at")
        .order("saved_at", { ascending: false })
        .order("id", { ascending: false });
      if (data.businessType !== "all") {
        query = query.eq("business_type", data.businessType);
      }
      const { data: batch, error } = await query.range(offset, offset + 999);
      if (error) throw new Error(`Could not load invoice history: ${error.message}`);
      records.push(...(batch ?? []));
      if (!batch || batch.length < 1000) return records;
    }
  });

export const importInvoiceHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        businessType: businessTypeSchema,
        records: z.array(legacyRecordSchema).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    for (const record of data.records) {
      const recordBusinessType = record.invoice["businessType"];
      const normalizedType = recordBusinessType === "liquor" ? "liquor" : "cargo";
      if (normalizedType !== data.businessType) {
        throw new Error("Invoice history record has a mismatched business type");
      }
    }

    if (data.records.length === 0) return { imported: 0 };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("invoice_history").upsert(
      data.records.map((record) => {
        const rawInvoiceNumber = record.invoice["invoiceNumber"];
        if (typeof rawInvoiceNumber !== "string") throw new Error("Invoice number is required");
        const invoiceNumber = normalizeInvoiceNumber(rawInvoiceNumber);
        if (!invoiceNumber) throw new Error("Invoice number is required");
        const invoice = { ...record.invoice, invoiceNumber };
        return {
          id: record.id,
          business_type: data.businessType,
          invoice_number: invoiceNumber,
          invoice_data: JSON.parse(JSON.stringify(invoice)) as NonNullable<Json>,
          saved_at: record.savedAt,
        };
      }),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) throw new Error(`Could not migrate local invoice history: ${error.message}`);
    return { imported: data.records.length };
  });

export const checkInvoiceNumber = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        businessType: businessTypeSchema,
        invoiceNumber: z.string(),
        excludeId: z.string().uuid().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    return {
      duplicate: await hasExistingInvoiceNumber(
        context.supabase,
        data.businessType,
        data.invoiceNumber,
        data.excludeId,
      ),
    };
  });

export const saveInvoiceHistoryRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        businessType: businessTypeSchema,
        id: z.string().uuid(),
        invoice: invoiceDataSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    if (
      data.invoice["businessType"] !== undefined &&
      data.invoice["businessType"] !== data.businessType
    ) {
      throw new Error("Invoice business type does not match its history");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return saveInvoiceHistory(supabaseAdmin, data.businessType, data.id, data.invoice);
  });

export const saveInvoiceHistoryWithNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        businessType: businessTypeSchema,
        id: z.string().uuid(),
        invoice: invoiceDataSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    if (
      data.invoice["businessType"] !== undefined &&
      data.invoice["businessType"] !== data.businessType
    ) {
      throw new Error("Invoice business type does not match its history");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return saveInvoiceHistory(supabaseAdmin, data.businessType, data.id, data.invoice);
  });

export const deleteInvoiceHistoryRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        businessType: businessTypeSchema,
        id: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireInvoiceHistoryAccess(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: deletedRecords, error } = await supabaseAdmin
      .from("invoice_history")
      .delete()
      .eq("id", data.id)
      .eq("business_type", data.businessType)
      .select("id");
    if (error) throw new Error(`Could not delete invoice from shared history: ${error.message}`);
    if (!deletedRecords?.length) throw new Error("Delete not allowed or item not found");
  });
