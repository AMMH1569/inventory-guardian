import { useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { Database } from "@/integrations/supabase/types";
import { normalizeHistorySavedAt } from "@/lib/invoice-maker/invoice-history-dates";
import { normalizeInvoiceNumber } from "@/lib/invoice-maker/invoice-number";
import {
  deleteInvoiceHistoryRecord,
  importInvoiceHistory,
  listInvoiceHistory,
  saveInvoiceHistoryRecord,
  saveInvoiceHistoryWithNumber,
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
const HISTORY_SYNC_KEY = "invoice-history-sync";
const HISTORY_QUERY_KEY = ["invoice-history"] as const;
const ALL_HISTORY_QUERY_KEY = [...HISTORY_QUERY_KEY, "all"] as const;

function storageKey(businessType: InvoiceBusinessType) {
  return `invoice-history-v2-${businessType}`;
}

function parseHistory(
  raw: string,
  businessType: InvoiceBusinessType,
  missingBusinessType: InvoiceBusinessType = businessType,
): HistoryRecord[] {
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
    const rawInvoice = record["invoice"] as Invoice;
    const normalized = normalizeInvoice({
      ...rawInvoice,
      businessType: rawInvoice.businessType ?? missingBusinessType,
      items: (rawInvoice.items ?? []).map((item) => ({
        ...item,
        unit: item.unit ?? (missingBusinessType === "liquor" ? "bottle" : "pcs"),
      })),
    });
    if ((normalized.businessType ?? "cargo") !== businessType) return [];
    return [
      {
        id: typeof record["id"] === "string" ? record["id"] : crypto.randomUUID(),
        savedAt: normalizeHistorySavedAt(
          record["savedAt"],
          rawInvoice.date || rawInvoice.issueDate || rawInvoice.dueDate,
        ),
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
    const migrated = parseHistory(legacy, businessType, "cargo");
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

function persistByBusinessType(records: HistoryRecord[]) {
  for (const businessType of ["cargo", "liquor"] as const) {
    persist(
      records.filter((record) => (record.invoice.businessType ?? "cargo") === businessType),
      businessType,
    );
  }
}

function notifyOtherTabs() {
  try {
    localStorage.setItem(HISTORY_SYNC_KEY, `${Date.now()}-${crypto.randomUUID()}`);
  } catch {
    // The server remains the source of truth; periodic refetch still syncs other tabs.
  }
}

function toHistoryRecord(record: StoredHistoryRecord): HistoryRecord {
  const rawInvoice = record.invoice_data as Invoice & {
    staff_code?: unknown;
    staffCode?: unknown;
    created_by_code?: unknown;
    createdByCode?: unknown;
    madeBy?: unknown;
  };
  const invoiceNumber = record.invoice_number;
  const staffCode = [
    rawInvoice.staffCode,
    rawInvoice.staff_code,
    rawInvoice.created_by_code,
    rawInvoice.createdByCode,
    rawInvoice.madeBy,
  ].find((value): value is string => typeof value === "string" && value.trim().length > 0);
  const businessType = record.business_type as InvoiceBusinessType;
  return {
    id: record.id,
    savedAt: record.saved_at,
    invoice: {
      ...normalizeInvoice({
        ...rawInvoice,
        invoiceNumber,
        businessType,
        ...(staffCode ? { staffCode } : {}),
        items: (rawInvoice.items ?? []).map((item) => ({
          ...item,
          unit: item.unit ?? (businessType === "liquor" ? "bottle" : "pcs"),
        })),
      }),
    },
  };
}

export function useInvoiceHistory(businessType: InvoiceBusinessType) {
  const queryClient = useQueryClient();
  const runList = useServerFn(listInvoiceHistory);
  const runImport = useServerFn(importInvoiceHistory);
  const runSave = useServerFn(saveInvoiceHistoryRecord);
  const runSaveWithNumber = useServerFn(saveInvoiceHistoryWithNumber);
  const runDelete = useServerFn(deleteInvoiceHistoryRecord);
  const queryKey = ALL_HISTORY_QUERY_KEY;
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === HISTORY_SYNC_KEY) {
        void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["invoice-sequence"] });
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      let records = (await runList({ data: { businessType: "all" } })).map(toHistoryRecord);
      const remoteIds = new Set(records.map((record) => record.id));
      let importedRecords = false;
      for (const localBusinessType of ["cargo", "liquor"] as const) {
        const localRecords = loadLocalHistory(localBusinessType).filter(
          (record) => !remoteIds.has(record.id),
        );
        for (let index = 0; index < localRecords.length; index += 500) {
          await runImport({
            data: {
              businessType: localBusinessType,
              records: localRecords.slice(index, index + 500),
            },
          });
        }
        importedRecords ||= localRecords.length > 0;
      }

      if (importedRecords) {
        records = (await runList({ data: { businessType: "all" } })).map(toHistoryRecord);
        void queryClient.invalidateQueries({ queryKey: ["invoice-sequence"] });
      }
      persistByBusinessType(records);
      return records;
    },
    refetchInterval: 15_000,
  });

  const save = useCallback(
    async (invoice: Invoice, id = crypto.randomUUID()) => {
      const normalized = normalizeInvoice({ ...invoice, businessType });
      const stored = await runSaveWithNumber({
        data: { id, businessType, invoice: normalized },
      });
      const record = toHistoryRecord(stored);
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) => [
        record,
        ...(previous ?? []).filter((entry) => entry.id !== record.id),
      ]);
      persistByBusinessType(queryClient.getQueryData<HistoryRecord[]>(queryKey) ?? [record]);
      void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["invoice-sequence"] });
      notifyOtherTabs();
      return record;
    },
    [businessType, queryClient, queryKey, runSaveWithNumber],
  );

  const update = useCallback(
    async (id: string, invoice: Invoice) => {
      const recordBusinessType = invoice.businessType ?? businessType;
      const normalized = normalizeInvoice({ ...invoice, businessType: recordBusinessType });
      const stored = await runSave({
        data: { id, businessType: recordBusinessType, invoice: normalized },
      });
      const updated = toHistoryRecord(stored);
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) =>
        [updated, ...(previous ?? []).filter((entry) => entry.id !== id)].sort(
          (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime(),
        ),
      );
      persistByBusinessType(queryClient.getQueryData<HistoryRecord[]>(queryKey) ?? [updated]);
      void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["invoice-sequence"] });
      notifyOtherTabs();
    },
    [businessType, queryClient, queryKey, runSave],
  );

  const remove = useCallback(
    async (id: string, recordBusinessType: InvoiceBusinessType = businessType) => {
      await runDelete({ data: { id, businessType: recordBusinessType } });
      queryClient.setQueryData<HistoryRecord[]>(queryKey, (previous) => {
        const remaining = (previous ?? []).filter((record) => record.id !== id);
        persistByBusinessType(remaining);
        return remaining;
      });
      void queryClient.invalidateQueries({ queryKey: HISTORY_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["invoice-sequence"] });
      notifyOtherTabs();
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
