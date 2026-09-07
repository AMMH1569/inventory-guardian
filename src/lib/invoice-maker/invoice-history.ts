import { useCallback, useEffect, useState } from "react";
import { normalizeInvoice, type Invoice } from "@/lib/invoice-maker/invoice-pdf";

export type HistoryRecord = {
  /** Unique record id (not the invoice number, which may repeat). */
  id: string;
  /** ISO date the invoice was saved to history. */
  savedAt: string;
  invoice: Invoice;
};

const KEY = "invoice-history-v1";

export function loadHistory(): HistoryRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r === "object" && r.invoice)
      .map((r) => ({
        id: typeof r.id === "string" ? r.id : crypto.randomUUID(),
        savedAt: typeof r.savedAt === "string" ? r.savedAt : new Date().toISOString(),
        invoice: normalizeInvoice(r.invoice as Invoice),
      }));
  } catch {
    return [];
  }
}

function persist(records: HistoryRecord[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    /* storage full/unavailable */
  }
}

export function useInvoiceHistory() {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setRecords(loadHistory());
    setLoaded(true);
  }, []);

  const save = useCallback((invoice: Invoice) => {
    const record: HistoryRecord = {
      id: crypto.randomUUID(),
      savedAt: new Date().toISOString(),
      invoice: normalizeInvoice(invoice),
    };
    setRecords((prev) => {
      const next = [record, ...prev];
      persist(next);
      return next;
    });
    return record;
  }, []);

  const update = useCallback((id: string, invoice: Invoice) => {
    setRecords((prev) => {
      const next = prev.map((r) =>
        r.id === id
          ? { ...r, savedAt: new Date().toISOString(), invoice: normalizeInvoice(invoice) }
          : r
      );
      persist(next);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setRecords((prev) => {
      const next = prev.filter((r) => r.id !== id);
      persist(next);
      return next;
    });
  }, []);

  return { records, loaded, save, update, remove };
}
