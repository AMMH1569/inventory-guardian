import { useCallback, useEffect, useState } from "react";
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

export function loadHistory(businessType: InvoiceBusinessType): HistoryRecord[] {
  try {
    const key = storageKey(businessType);
    const current = localStorage.getItem(key);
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
    /* storage full/unavailable */
  }
}

export function useInvoiceHistory(businessType: InvoiceBusinessType) {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setRecords(loadHistory(businessType));
    setLoaded(true);
  }, [businessType]);

  const save = useCallback(
    (invoice: Invoice) => {
      const record: HistoryRecord = {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        invoice: normalizeInvoice({ ...invoice, businessType }),
      };
      setRecords((prev) => {
        const next = [record, ...prev];
        persist(next, businessType);
        return next;
      });
      return record;
    },
    [businessType],
  );

  const update = useCallback(
    (id: string, invoice: Invoice) => {
      setRecords((prev) => {
        const next = prev.map((r) =>
          r.id === id
            ? {
                ...r,
                savedAt: new Date().toISOString(),
                invoice: normalizeInvoice({ ...invoice, businessType }),
              }
            : r,
        );
        persist(next, businessType);
        return next;
      });
    },
    [businessType],
  );

  const remove = useCallback(
    (id: string) => {
      setRecords((prev) => {
        const next = prev.filter((r) => r.id !== id);
        persist(next, businessType);
        return next;
      });
    },
    [businessType],
  );

  return { records, loaded, save, update, remove };
}
