import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { Database } from "@/integrations/supabase/types";
import {
  deleteInvoiceHistoryRecord,
  importInvoiceHistory,
  listInvoiceHistory,
  saveInvoiceHistoryRecord,
} from "@/lib/invoice-maker/invoice-history.functions";
import {
  normalizeInvoice,
  type Invoice,
  type InvoiceBusinessType,
} from "@/lib/invoice-maker/invoice-pdf";

export type HistoryRecord = {
  /** Unique record id (not the invoice number, which may repeat). */
  id: string;
  /** ISO date the invoice was saved to history. */
  savedAt: string;
  invoice: Invoice;
};

type StoredHistoryRecord = Database["public"]["Tables"]["invoice_history"]["Row"];

const LEGACY_KEY = "invoice-history-v1";

function storageKey(businessType: InvoiceBusinessType) {
  return `invoice-history-v2-${businessType}`;
}

function parseHistory(raw: string, businessType: InvoiceBusinessType): HistoryRecord[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry): HistoryRecord[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    if (
      !record["invoice"] ||
      typeof record["invoice"] !== "object" ||
      Array.isArray(record["invoice"])
    )
      return [];
    const normalized = normalizeInvoice(record["invoice"] as Invoice);
    if ((normalized.businessType ?? "cargo") !== businessType) return [];
    return [
      {
        id: typeof record["id"] === "string" ? record["id"] : crypto.randomUUID(),
        savedAt:
          typeof record["savedAt"] === "string" ? record["savedAt"] : new Date().toISOString(),
        invoice: { ...normalized, businessType },
      },
    ];
  });
}

function loadLocalHistory(businessType: InvoiceBusinessType): HistoryRecord[] {
  try {
    const current = localStorage.getItem(storageKey(businessType));
    if (current !== null) return parseHistory(current, businessType);

    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === null) return [];
    const migrated = parseHistory(legacy, businessType);
    persist(migrated, businessType);
    return migrated;
  } catch {
    return [];
  }
}

function persist(records: HistoryRecord[], businessType: InvoiceBusinessType) {
  try {
    localStorage.setItem(storageKey(businessType), JSON.stringify(records));
  } catch {
    /* Local cache is best-effort; shared history is stored in Supabase. */
  }
}

function toHistoryRecord(record: StoredHistoryRecord): HistoryRecord {
  return {
    id: record.id,
    savedAt: record.saved_at,
    invoice: {
      ...normalizeInvoice(record.invoice_data as Invoice),
      businessType: record.business_type as InvoiceBusinessType,
    },
  };
}

export function useInvoiceHistory(businessType: InvoiceBusinessType) {
  const queryClient = useQueryClient();
  const runList = useServerFn(listInvoiceHistory);
  const runImport = useServerFn(importInvoiceHistory);
  const runSave = useServerFn(saveInvoiceHistoryRecord);
  const runDelete = useServerFn(deleteInvoiceHistoryRecord);
  const queryKey = useMemo(() => ["invoice-history", businessType] as const, [businessType]);
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      let records = (await runList({ data: { businessType } })).map(toHistoryRecord);
      const remoteIds = new Set(records.map((record) => record.id));
      const localRecords = loadLocalHistory(businessType).filter(
        (record) => !remoteIds.has(record.id),
      );

      for (let index = 0; index < localRecords.length; index += 500) {
        await runImport({
          data: {
            businessType,
            records: localRecords.slice(index, index + 500),
          },
        });
      }

      if (localRecords.length > 0) {
        records = (await runList({ data: { businessType } })).map(toHistoryRecord);
      }
      persist(records, businessType);
      return records;
    },
    refetchInterval: 15_000,
  });

  const save = useCallback(
    async (invoice: Invoice) => {
      const normalized = normalizeInvoice({ ...invoice, businessType });
      const stored = await runSave({
        data: { id: crypto.randomUUID(), businessType, invoice: normalized },
      });
      const record = toHistoryRecord(stored);
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) => [
        record,
        ...(previous ?? []).filter((entry) => entry.id !== record.id),
      ]);
      persist(queryClient.getQueryData<HistoryRecord[]>(queryKey) ?? [record], businessType);
      return record;
    },
    [businessType, queryClient, queryKey, runSave],
  );

  const update = useCallback(
    async (id: string, invoice: Invoice) => {
      const normalized = normalizeInvoice({ ...invoice, businessType });
      const stored = await runSave({ data: { id, businessType, invoice: normalized } });
      const updated = toHistoryRecord(stored);
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) =>
        [updated, ...(previous ?? []).filter((entry) => entry.id !== id)].sort(
          (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime(),
        ),
      );
      persist(queryClient.getQueryData<HistoryRecord[]>(queryKey) ?? [updated], businessType);
    },
    [businessType, queryClient, queryKey, runSave],
  );

  const remove = useCallback(
    async (id: string) => {
      await runDelete({ data: { id, businessType } });
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) => {
        const remaining = (previous ?? []).filter((record) => record.id !== id);
        persist(remaining, businessType);
        return remaining;
      });
    },
    [businessType, queryClient, queryKey, runDelete],
  );

  return {
    records: query.data ?? [],
    loaded: query.isSuccess,
    error: query.error,
    isLoading: query.isLoading,
    save,
    update,
    remove,
  };
}
