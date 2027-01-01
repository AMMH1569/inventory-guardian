import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Trash2,
  Download,
  Settings,
  Printer,
  History,
  Eye,
  Save,
  X,
  Pencil,
  ArrowLeft,
  Calendar,
} from "lucide-react";
import { toast } from "sonner";
import { safeNumber } from "@/lib/safe-number";
import { getLocalDateString } from "@/lib/date";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CURRENCIES,
  CURRENCY_CODES,
  UNITS,
  computeTotals,
  calculateLineTotal,
  downloadInvoiceImageFiles,
  formatMoney,
  formatMoneyWithCurrencyCode,
  formatQuantity,
  formatQuantityWithUnit,
  generateInvoiceImage,
  generateInvoicePdf,
  hasInventoryLines,
  shareInvoiceImageFiles,
  type Currency,
  type Invoice,
  type InvoiceBusinessType,
  type LineItem,
  type PaymentStatus,
  type Unit,
} from "@/lib/invoice-maker/invoice-pdf";
import {
  DEFAULT_SETTINGS,
  DEFAULT_PAYMENT_METHODS,
  formatPaymentMethod,
  formatPaymentMethods,
  formatInvoiceNumber,
  mergePaymentMethods,
  type PaymentMethod,
  useInvoiceSettings,
  type InvoiceSettings,
} from "@/lib/invoice-maker/invoice-settings";
import {
  addInvoicePaymentMethod,
  listInvoicePaymentMethods,
} from "@/lib/invoice-maker/payment-methods.functions";
import { checkInvoiceNumber } from "@/lib/invoice-maker/invoice-history.functions";
import {
  DEFAULT_COMPANY_SETTINGS,
  normalizeInventoryDefaults,
  normalizeCompanySettings,
  useSharedSettings,
} from "@/lib/shared-settings";
import { calculateLiquorBottlePrice } from "@/lib/liquor-pricing";
import { InvoiceSettingsDialog } from "@/components/invoice-maker/invoice-settings-dialog";
import { useInvoiceHistory, type HistoryRecord } from "@/lib/invoice-maker/invoice-history";
import { normalizeInvoiceNumber } from "@/lib/invoice-maker/invoice-number";
import {
  findNextFreeInvoiceNumber,
  getInvoiceNumberSuggestionUpdate,
  isDuplicateInvoiceNumberError,
  type InvoiceNumberSource,
} from "@/lib/invoice-maker/invoice-number-validation";
import {
  applyInventoryProductSelection,
  getInventoryProductDescriptionError,
} from "@/lib/invoice-maker/invoice-product-lines";
import { getInvoiceResetSettings } from "@/lib/invoice-maker/invoice-reset";
import { getNextInvoiceNumber } from "@/lib/invoice-maker/invoice-settings.functions";
import {
  InvoicePaper,
  PAPER_H,
  PAPER_W,
  formatDate,
} from "@/components/invoice-maker/invoice-paper";
import {
  InventoryProductPicker,
  useInventoryProducts,
} from "@/components/invoice-maker/inventory-product-picker";
import {
  ensureReference,
  reverseInvoiceInventory,
  syncInvoiceInventory,
} from "@/lib/invoice-maker/inventory-sync";
import { getCurrentStaffCode } from "@/lib/staff-code";

const today = getLocalDateString;
const uid = () => Math.random().toString(36).slice(2, 9);
const MAX_INVOICE_ITEMS = 10;

function companyDetails(company: ReturnType<typeof normalizeCompanySettings>) {
  return [
    company.address,
    company.phone,
    company.email && `Email: ${company.email}`,
    company.tax_id && `Tax ID: ${company.tax_id}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function createFreshInvoice(
  settings: InvoiceSettings,
  company = DEFAULT_COMPANY_SETTINGS,
  paymentMethods: PaymentMethod[] = DEFAULT_PAYMENT_METHODS,
  staffCode = "",
  businessType: InvoiceBusinessType = "cargo",
): Invoice {
  return {
    businessType,
    invoiceNumber: formatInvoiceNumber(settings, businessType),
    date: today(),
    currency: settings.defaultCurrency,
    paymentStatus: settings.defaultPaymentStatus,
    inventoryReference: crypto.randomUUID(),
    taxRate: settings.defaultTaxRate,
    fromName: company.name,
    fromDetails: companyDetails(company),
    logoUrl: company.logo_url,
    ...(staffCode ? { staffCode } : {}),
    toName: "",
    toDetails: "",
    items: [
      {
        id: uid(),
        description: "",
        quantity: 1,
        unit: settings.defaultUnit,
        rate: 0,
        carryFeeRate: 0,
        carryFeeCurrency: settings.defaultCurrency,
      },
    ],
    discount: 0,
    shippingFee: 0,
    deliveryFee: 0,
    orderFee: 0,
    orderFeeCurrency: settings.defaultCurrency,
    notes: settings.defaultNotes,
    paymentDetails: formatPaymentMethods(paymentMethods.filter((method) => method.active)),
  };
}

function formatNextInvoiceNumber(
  settings: InvoiceSettings,
  businessType: InvoiceBusinessType,
  nextNumber: number,
) {
  const nextSettings =
    businessType === "cargo"
      ? { ...settings, nextCargoInvoiceNumber: nextNumber }
      : {
          ...settings,
          nextInvoiceNumber: nextNumber,
          nextLiquorInvoiceNumber: nextNumber,
        };
  return formatInvoiceNumber(nextSettings, businessType);
}

function updateInvoiceCurrency(invoice: Invoice, currency: Currency): Invoice {
  return {
    ...invoice,
    currency,
  };
}

export function InvoiceMakerPage({ businessType }: { businessType: InvoiceBusinessType }) {
  const qc = useQueryClient();
  const { settings, save, loaded } = useInvoiceSettings();
  const sharedSettingsQuery = useSharedSettings();
  const company = normalizeCompanySettings(sharedSettingsQuery.data?.["company"]);
  const inventoryDefaults = normalizeInventoryDefaults(
    sharedSettingsQuery.data?.["inventory_defaults"],
  );
  const inventoryProducts = useInventoryProducts();
  const {
    records,
    save: saveToHistory,
    update: updateHistoryRecord,
    remove: removeFromHistory,
    error: historyError,
    isLoading: historyLoading,
  } = useInvoiceHistory(businessType);
  const runListPaymentMethods = useServerFn(listInvoicePaymentMethods);
  const runAddPaymentMethod = useServerFn(addInvoicePaymentMethod);
  const runCheckInvoiceNumber = useServerFn(checkInvoiceNumber);
  const runGetNextInvoiceNumber = useServerFn(getNextInvoiceNumber);
  const sequenceQueryKey = ["invoice-sequence", "validated", businessType] as const;
  const getNextAvailableInvoiceNumber = useCallback(async () => {
    const candidate = await runGetNextInvoiceNumber({ data: { businessType } });
    return findNextFreeInvoiceNumber(candidate, async (number) => {
      const { duplicate } = await runCheckInvoiceNumber({
        data: {
          businessType,
          invoiceNumber: formatNextInvoiceNumber(settings, businessType, number),
          excludeId: null,
        },
      });
      return duplicate;
    });
  }, [businessType, runCheckInvoiceNumber, runGetNextInvoiceNumber, settings]);
  const sequenceQuery = useQuery({
    queryKey: sequenceQueryKey,
    queryFn: getNextAvailableInvoiceNumber,
    refetchInterval: 10_000,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paymentMethodDialogOpen, setPaymentMethodDialogOpen] = useState(false);
  const [paymentMethodDraft, setPaymentMethodDraft] = useState({
    label: "",
    accountName: "",
    accountNumber: "",
  });
  const isAdminQuery = useQuery({
    queryKey: ["invoice-settings-admin"],
    queryFn: async () => {
      const { data: user, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user.user) return false;
      const { data, error } = await supabase.rpc("has_role", {
        _user_id: user.user.id,
        _role: "admin",
      });
      if (error) throw error;
      return data;
    },
  });
  const [view, setView] = useState<"editor" | "history">("editor");
  const [dlRecord, setDlRecord] = useState<HistoryRecord | null>(null);
  const dlRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<HistoryRecord | null>(null);
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [viewingHistoryId, setViewingHistoryId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [manualSavePages, setManualSavePages] = useState<File[] | null>(null);
  const [manualSaveInvoiceNumber, setManualSaveInvoiceNumber] = useState("");
  const pendingHistoryIdRef = useRef<ReturnType<typeof crypto.randomUUID> | null>(null);

  const paymentMethodsQuery = useQuery({
    queryKey: ["invoice-payment-methods"],
    queryFn: () => runListPaymentMethods({}),
    refetchInterval: 15_000,
  });
  const staffCodeQuery = useQuery({
    queryKey: ["current-staff-code"],
    queryFn: getCurrentStaffCode,
  });
  const paymentMethods = useMemo(
    () => mergePaymentMethods(paymentMethodsQuery.data ?? []),
    [paymentMethodsQuery.data],
  );

  const [invoice, setInvoice] = useState<Invoice>(() => {
    const freshInvoice = createFreshInvoice(
      DEFAULT_SETTINGS,
      DEFAULT_COMPANY_SETTINGS,
      DEFAULT_PAYMENT_METHODS,
      "",
      businessType,
    );
    return { ...freshInvoice, invoiceNumber: "" };
  });
  const invoiceRef = useRef(invoice);
  invoiceRef.current = invoice;
  const invoiceNumberSourceRef = useRef<InvoiceNumberSource>("suggested");
  const invoiceNumberRefreshRef = useRef(0);
  const [invoiceNumberUpdateNote, setInvoiceNumberUpdateNote] = useState<string | null>(null);
  const [invoiceReady, setInvoiceReady] = useState(false);
  const [invoiceReadyError, setInvoiceReadyError] = useState<string | null>(null);
  const invoiceProductDescriptionError = useMemo(
    () => getInventoryProductDescriptionError(invoice, inventoryProducts.products),
    [invoice, inventoryProducts.products],
  );
  const normalizedInvoiceNumber = normalizeInvoiceNumber(invoice.invoiceNumber);
  const invoiceNumberRecordId = editingHistoryId ?? viewingHistoryId;
  const invoiceNumberQuery = useQuery({
    queryKey: [
      "invoice-number-availability",
      businessType,
      normalizedInvoiceNumber,
      invoiceNumberRecordId,
    ],
    queryFn: () =>
      runCheckInvoiceNumber({
        data: {
          businessType,
          invoiceNumber: normalizedInvoiceNumber,
          excludeId: invoiceNumberRecordId,
        },
      }),
    enabled: normalizedInvoiceNumber.length > 0,
    staleTime: 0,
    gcTime: 0,
  });
  const fetchNextInvoiceSuggestion = useCallback(async () => {
    const result = await getNextAvailableInvoiceNumber();
    const currentSuffix = Number(
      /(\d+)$/.exec(normalizeInvoiceNumber(invoiceRef.current.invoiceNumber))?.[1],
    );
    return {
      invoiceNumber: formatNextInvoiceNumber(settings, businessType, result.number),
      wasCurrentTaken: result.skippedNumbers.includes(currentSuffix),
    };
  }, [businessType, getNextAvailableInvoiceNumber, settings]);
  const applyInvoiceSuggestion = useCallback((nextNumber: string, wasDuplicate = false) => {
    const currentNumber = invoiceRef.current.invoiceNumber;
    const update = getInvoiceNumberSuggestionUpdate(
      currentNumber,
      nextNumber,
      invoiceNumberSourceRef.current,
      wasDuplicate,
    );
    if (!update) return false;

    invoiceNumberRefreshRef.current += 1;
    invoiceRef.current = { ...invoiceRef.current, invoiceNumber: update.invoiceNumber };
    setInvoice((current) =>
      invoiceNumberSourceRef.current === "suggested" && current.invoiceNumber === currentNumber
        ? { ...current, invoiceNumber: update.invoiceNumber }
        : current,
    );
    setInvoiceNumberUpdateNote(update.message);
    return true;
  }, []);
  const refreshInvoiceSuggestion = useCallback(
    async (wasDuplicate = false) => {
      if (invoiceNumberSourceRef.current !== "suggested") return false;
      const requestId = ++invoiceNumberRefreshRef.current;
      const suggestion = await fetchNextInvoiceSuggestion();
      if (
        requestId !== invoiceNumberRefreshRef.current ||
        invoiceNumberSourceRef.current !== "suggested"
      ) {
        return false;
      }
      return applyInvoiceSuggestion(
        suggestion.invoiceNumber,
        wasDuplicate || suggestion.wasCurrentTaken,
      );
    },
    [applyInvoiceSuggestion, fetchNextInvoiceSuggestion],
  );
  const selectedPaymentMethod =
    paymentMethods.find(
      (method) => method.active && formatPaymentMethod(method) === invoice.paymentDetails,
    )?.id ?? "custom";
  const invoiceSetupError =
    invoiceReadyError ??
    (sequenceQuery.isError
      ? "Could not load the next invoice number."
      : sharedSettingsQuery.isError
        ? "Could not load invoice settings."
        : paymentMethodsQuery.isError
          ? "Could not load shared payment methods."
          : staffCodeQuery.isError
            ? "Could not load your staff code."
            : null);

  const applied = useRef(false);
  const defaultPaymentDetails = useRef<string | null>(null);
  useEffect(() => {
    if (
      !loaded ||
      !sharedSettingsQuery.isSuccess ||
      !sequenceQuery.isSuccess ||
      sequenceQuery.isFetching ||
      !paymentMethodsQuery.isSuccess ||
      !staffCodeQuery.isSuccess ||
      applied.current
    )
      return;
    applied.current = true;
    invoiceNumberSourceRef.current = "suggested";
    invoiceNumberRefreshRef.current += 1;
    setInvoiceNumberUpdateNote(null);
    const initialPaymentDetails = formatPaymentMethods(
      paymentMethods.filter((method) => method.active),
    );
    defaultPaymentDetails.current = initialPaymentDetails;
    setInvoice((p) => {
      const staffCode = p.staffCode || staffCodeQuery.data;
      return {
        ...updateInvoiceCurrency(p, settings.defaultCurrency),
        businessType: p.businessType ?? businessType,
        invoiceNumber: formatNextInvoiceNumber(settings, businessType, sequenceQuery.data.number),
        currency: settings.defaultCurrency,
        orderFeeCurrency:
          p.orderFeeCurrency === p.currency || !p.orderFeeCurrency
            ? settings.defaultCurrency
            : p.orderFeeCurrency,
        taxRate: settings.defaultTaxRate,
        paymentStatus: settings.defaultPaymentStatus,
        fromName: company.name,
        fromDetails: companyDetails(company),
        logoUrl: company.logo_url,
        ...(staffCode ? { staffCode } : {}),
        notes: settings.defaultNotes,
        paymentDetails: initialPaymentDetails,
        items: p.items.map((i) => ({
          ...i,
          unit: i.unit ?? settings.defaultUnit,
          carryFeeCurrency:
            i.carryFeeCurrency === p.currency || !i.carryFeeCurrency
              ? settings.defaultCurrency
              : i.carryFeeCurrency,
        })),
      };
    });
    setInvoiceReadyError(null);
    setInvoiceReady(true);
  }, [
    businessType,
    loaded,
    sharedSettingsQuery.isSuccess,
    sequenceQuery.isSuccess,
    sequenceQuery.isFetching,
    sequenceQuery.data,
    paymentMethodsQuery.isSuccess,
    staffCodeQuery.isSuccess,
    staffCodeQuery.data,
    settings,
    company,
    paymentMethods,
  ]);

  useEffect(() => {
    if (
      !invoiceReady ||
      !sequenceQuery.isSuccess ||
      sequenceQuery.isFetching ||
      invoiceNumberSourceRef.current !== "suggested"
    )
      return;
    const currentSuffix = Number(
      /(\d+)$/.exec(normalizeInvoiceNumber(invoiceRef.current.invoiceNumber))?.[1],
    );
    applyInvoiceSuggestion(
      formatNextInvoiceNumber(settings, businessType, sequenceQuery.data.number),
      sequenceQuery.data.skippedNumbers.includes(currentSuffix),
    );
  }, [
    applyInvoiceSuggestion,
    businessType,
    invoiceReady,
    sequenceQuery.data,
    sequenceQuery.isFetching,
    sequenceQuery.isSuccess,
    settings,
  ]);

  useEffect(() => {
    if (!paymentMethodsQuery.isSuccess || defaultPaymentDetails.current === null) return;
    const previousDefault = defaultPaymentDetails.current;
    const nextDefault = formatPaymentMethods(paymentMethods.filter((method) => method.active));
    if (nextDefault === previousDefault) return;

    defaultPaymentDetails.current = nextDefault;
    setInvoice((current) =>
      current.paymentDetails === previousDefault
        ? { ...current, paymentDetails: nextDefault }
        : current,
    );
  }, [paymentMethods, paymentMethodsQuery.isSuccess]);

  useEffect(() => {
    if (sharedSettingsQuery.error) {
      toast.error(`Could not load shared settings: ${sharedSettingsQuery.error.message}`);
    }
  }, [sharedSettingsQuery.error]);

  useEffect(() => {
    if (staffCodeQuery.error) {
      toast.error(staffCodeQuery.error.message);
    }
  }, [staffCodeQuery.error]);

  const set = <K extends keyof Invoice>(key: K, value: Invoice[K]) => {
    setInvoice((p) => ({ ...p, [key]: value }));
  };

  const addPaymentMethodMutation = useMutation({
    mutationFn: async (method: PaymentMethod) => {
      await runAddPaymentMethod({ data: method });
      return method;
    },
    onSuccess: (method) => {
      toast.success("Payment method added");
      void qc.invalidateQueries({ queryKey: ["invoice-payment-methods"] });
      setInvoice((current) => ({
        ...current,
        paymentDetails: current.paymentDetails.trim()
          ? `${current.paymentDetails.trim()}\n\n${formatPaymentMethod(method)}`
          : formatPaymentMethod(method),
      }));
      setPaymentMethodDialogOpen(false);
      setPaymentMethodDraft({ label: "", accountName: "", accountNumber: "" });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateItem = (id: string, patch: Partial<LineItem>) =>
    setInvoice((p) => ({
      ...p,
      items: p.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    }));

  const totals = useMemo(() => computeTotals(invoice), [invoice]);
  const duplicateInvoiceNumber = invoiceNumberQuery.data?.duplicate ?? false;
  const canUseInvoiceNumber =
    !!normalizedInvoiceNumber &&
    invoiceNumberQuery.isSuccess &&
    !invoiceNumberQuery.isFetching &&
    !duplicateInvoiceNumber;
  const invoiceNumberCheckMessage = duplicateInvoiceNumber
    ? `This invoice number is already used by another ${businessType} invoice. Choose a different number.`
    : invoiceNumberQuery.isError
      ? "Could not verify this invoice number. Refresh the page before saving or exporting."
      : !normalizedInvoiceNumber
        ? "Enter an invoice number."
        : "Checking invoice number. Please wait.";

  useEffect(() => {
    if (!duplicateInvoiceNumber || editingHistoryId || viewingHistoryId) return;
    const currentNumber = normalizedInvoiceNumber;
    if (invoiceNumberSourceRef.current === "suggested") {
      void refreshInvoiceSuggestion(true).catch((error) => {
        toast.error(
          error instanceof Error
            ? `Could not refresh the invoice number: ${error.message}`
            : "Could not refresh the invoice number.",
        );
      });
      return;
    }

    let cancelled = false;
    void fetchNextInvoiceSuggestion()
      .then((suggestion) => {
        if (
          !cancelled &&
          normalizeInvoiceNumber(invoiceRef.current.invoiceNumber) === currentNumber
        ) {
          setInvoiceNumberUpdateNote(
            `${currentNumber} is already used. The next suggested number is ${suggestion.invoiceNumber}; enter it manually, then save again.`,
          );
        }
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? `Could not load the next invoice number: ${error.message}`
              : "Could not load the next invoice number.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    duplicateInvoiceNumber,
    editingHistoryId,
    fetchNextInvoiceSuggestion,
    normalizedInvoiceNumber,
    refreshInvoiceSuggestion,
    viewingHistoryId,
  ]);

  useEffect(() => {
    const refreshOnFocus = () => {
      if (
        document.visibilityState !== "visible" ||
        invoiceNumberSourceRef.current !== "suggested" ||
        editingHistoryId ||
        viewingHistoryId
      )
        return;
      void refreshInvoiceSuggestion().catch((error) => {
        toast.error(
          error instanceof Error
            ? `Could not refresh the invoice number: ${error.message}`
            : "Could not refresh the invoice number.",
        );
      });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
    };
  }, [editingHistoryId, refreshInvoiceSuggestion, viewingHistoryId]);

  const downloadPdf = async () => {
    if (!invoiceReady) {
      toast.error(invoiceSetupError ?? "Invoice details are still loading. Please wait.");
      return;
    }
    if (invoiceProductDescriptionError) {
      toast.error(invoiceProductDescriptionError);
      return;
    }
    if (!canUseInvoiceNumber) {
      toast.error(invoiceNumberCheckMessage ?? "Checking invoice number. Please wait.");
      return;
    }
    if (!printRef.current || busy || saving) return;
    setBusy(true);
    try {
      await generateInvoicePdf(printRef.current, invoice);
    } catch (error) {
      console.error("Invoice PDF export failed", error);
      toast.error("Could not export the invoice PDF. Please try again or save it as images.");
    } finally {
      setBusy(false);
    }
  };

  const printInvoice = () => {
    if (invoiceProductDescriptionError) {
      toast.error(invoiceProductDescriptionError);
      return;
    }
    if (!canUseInvoiceNumber) {
      toast.error(invoiceNumberCheckMessage ?? "Checking invoice number. Please wait.");
      return;
    }
    if (invoiceReady) window.print();
  };

  // Download PDF for a history record via a hidden full-length paper node.
  useEffect(() => {
    if (!dlRecord) return;
    const productError = getInventoryProductDescriptionError(
      dlRecord.invoice,
      inventoryProducts.products,
    );
    if (productError) {
      toast.error(productError);
      setDlRecord(null);
      return;
    }
    const node = dlRef.current;
    if (!node) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        await generateInvoicePdf(node, dlRecord.invoice);
      } catch (error) {
        console.error("Invoice history PDF export failed", error);
        if (!cancelled) toast.error("Could not export this invoice PDF. Please try again.");
      } finally {
        if (!cancelled) {
          setBusy(false);
          setDlRecord(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dlRecord, inventoryProducts.products]);

  const viewFromHistory = (record: HistoryRecord) => {
    pendingHistoryIdRef.current = null;
    invoiceNumberSourceRef.current = "existing";
    invoiceNumberRefreshRef.current += 1;
    setInvoiceNumberUpdateNote(null);
    setInvoice(record.invoice);
    setView("editor");
    setEditingHistoryId(null);
    setViewingHistoryId(record.id);
  };

  const editFromHistory = (record: HistoryRecord) => {
    pendingHistoryIdRef.current = null;
    invoiceNumberSourceRef.current = "existing";
    invoiceNumberRefreshRef.current += 1;
    setInvoiceNumberUpdateNote(null);
    setInvoice(record.invoice);
    setView("editor");
    setEditingHistoryId(record.id);
    setViewingHistoryId(null);
  };

  const onSaveSettings = async (next: InvoiceSettings) => {
    try {
      await save(next);
      setInvoice((p) => ({ ...p, currency: p.currency || next.defaultCurrency }));
      toast.success("Shared invoice settings saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save invoice settings");
      throw error;
    }
  };

  /** Saving settles inventory and stores the normalized invoice number in shared history. */
  const handleSave = async () => {
    if (saving || busy) return;
    if (!invoiceReady) {
      toast.error(invoiceSetupError ?? "Invoice details are still loading. Please wait.");
      return;
    }
    if (invoiceProductDescriptionError) {
      toast.error(invoiceProductDescriptionError);
      return;
    }
    setSaving(true);
    try {
      if (
        invoiceNumberSourceRef.current === "suggested" &&
        !editingHistoryId &&
        !viewingHistoryId
      ) {
        let changed = false;
        try {
          changed = await refreshInvoiceSuggestion();
        } catch (error) {
          toast.error(
            error instanceof Error
              ? `Could not verify the latest invoice number: ${error.message}`
              : "Could not verify the latest invoice number.",
          );
          return;
        }
        if (changed) {
          toast.info("The suggested invoice number changed. Review it and select Save again.");
          return;
        }
      }

      const currentInvoiceNumber = normalizeInvoiceNumber(invoiceRef.current.invoiceNumber);
      if (!currentInvoiceNumber) {
        toast.error("Enter an invoice number.");
        return;
      }
      let staffCode = editingHistoryId ? invoice.staffCode : undefined;
      if (!staffCode) {
        try {
          staffCode = (await getCurrentStaffCode()) ?? undefined;
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Could not load your staff code");
          return;
        }
      }
      if (!staffCode) {
        toast.error("Ask an administrator to assign your staff code before saving this invoice.");
        return;
      }
      const invoiceWithStaffCode = {
        ...invoiceRef.current,
        invoiceNumber: currentInvoiceNumber,
        businessType: invoice.businessType ?? businessType,
        staffCode,
      };
      try {
        const numberCheck = await runCheckInvoiceNumber({
          data: {
            businessType,
            invoiceNumber: currentInvoiceNumber,
            excludeId: editingHistoryId,
          },
        });
        if (numberCheck.duplicate) {
          const currentWasSuggested = invoiceNumberSourceRef.current === "suggested";
          const suggestion = await fetchNextInvoiceSuggestion();
          const nextNumber = suggestion.invoiceNumber;
          const changed = currentWasSuggested ? applyInvoiceSuggestion(nextNumber, true) : false;
          if (changed) {
            toast.info(
              `${currentInvoiceNumber} was just taken. The form now has ${nextNumber}; select Save again.`,
            );
          } else {
            setInvoiceNumberUpdateNote(
              `${currentInvoiceNumber} is already used. The next suggested number is ${nextNumber}; enter it manually, then save again.`,
            );
            toast.error(
              `This invoice number is already used. Enter ${nextNumber} manually and save again.`,
            );
          }
          return;
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not verify this invoice number. Please try again.",
        );
        return;
      }

      // Lock in a stable reference before the first attempt so retries reuse it.
      const reference = ensureReference(invoiceWithStaffCode);
      const withRef: Invoice = hasInventoryLines(invoiceWithStaffCode)
        ? { ...invoiceWithStaffCode, inventoryReference: reference }
        : invoiceWithStaffCode;
      if (withRef !== invoice) {
        invoiceRef.current = withRef;
        setInvoice(withRef);
      }

      const res = await syncInvoiceInventory(withRef, { isEdit: !!editingHistoryId });
      if (!res.ok) {
        if (res.invoice) {
          setInvoice(res.invoice);
          if (editingHistoryId) {
            try {
              await updateHistoryRecord(editingHistoryId, res.invoice);
            } catch (error) {
              toast.error(
                error instanceof Error ? error.message : "Could not update shared invoice history",
              );
            }
          }
        }
        toast.error(res.error);
        return;
      }
      let finalInvoice = res.invoice;
      invoiceRef.current = finalInvoice;
      setInvoice(finalInvoice);

      try {
        if (editingHistoryId) {
          await updateHistoryRecord(editingHistoryId, finalInvoice);
        } else {
          const historyId = pendingHistoryIdRef.current ?? crypto.randomUUID();
          pendingHistoryIdRef.current = historyId;
          const savedRecord = await saveToHistory(finalInvoice, historyId);
          finalInvoice = savedRecord.invoice;
          pendingHistoryIdRef.current = null;
          invoiceRef.current = finalInvoice;
          setInvoice(finalInvoice);
        }
      } catch (error) {
        if (isDuplicateInvoiceNumberError(error)) {
          try {
            const suggestion = await fetchNextInvoiceSuggestion();
            const nextNumber = suggestion.invoiceNumber;
            const currentWasSuggested =
              invoiceNumberSourceRef.current === "suggested" &&
              !editingHistoryId &&
              !viewingHistoryId;
            const changed = currentWasSuggested ? applyInvoiceSuggestion(nextNumber, true) : false;
            if (changed) {
              toast.info(
                `The invoice number was just taken. The form now has ${nextNumber}; select Save again.`,
              );
            } else {
              setInvoiceNumberUpdateNote(
                `${currentInvoiceNumber} is already used. The next suggested number is ${nextNumber}; enter it manually, then save again.`,
              );
              toast.error(
                `This invoice number is already used. Enter ${nextNumber} manually and save again.`,
              );
            }
          } catch (refreshError) {
            toast.error(
              `The invoice number was a duplicate, and the next number could not be loaded: ${
                refreshError instanceof Error ? refreshError.message : "Unknown error"
              }`,
            );
          }
          return;
        }
        toast.error(
          `Inventory was updated, but the invoice could not be saved to shared history: ${
            error instanceof Error ? error.message : "Unknown error"
          }`,
        );
        return;
      }

      let imageSaveError: unknown = null;
      let imageSaveResult: Awaited<ReturnType<typeof generateInvoiceImage>> | null = null;
      try {
        if (!printRef.current) throw new Error("The invoice preview is not ready.");
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        imageSaveResult = await generateInvoiceImage(printRef.current, finalInvoice);
        if (imageSaveResult.action === "manual-save") {
          setManualSavePages(imageSaveResult.pages ?? []);
          setManualSaveInvoiceNumber(finalInvoice.invoiceNumber);
        }
      } catch (error) {
        imageSaveError = error;
        console.error("Invoice image export failed", error);
      }

      if (editingHistoryId) {
        pendingHistoryIdRef.current = null;
        setEditingHistoryId(null);
      }
      setViewingHistoryId(null);
      invoiceNumberSourceRef.current = "suggested";
      invoiceNumberRefreshRef.current += 1;
      setInvoiceNumberUpdateNote(null);
      try {
        const nextNumberResult = await getNextAvailableInvoiceNumber();
        qc.setQueryData(sequenceQueryKey, nextNumberResult);
        const nextNumber = nextNumberResult.number;
        const freshInvoice = createFreshInvoice(
          {
            ...getInvoiceResetSettings(settings, businessType),
            ...(businessType === "cargo"
              ? { nextCargoInvoiceNumber: nextNumber }
              : {
                  nextInvoiceNumber: nextNumber,
                  nextLiquorInvoiceNumber: nextNumber,
                }),
          },
          company,
          paymentMethods,
          staffCode,
          businessType,
        );
        invoiceRef.current = freshInvoice;
        setInvoice(freshInvoice);
      } catch (error) {
        const imageStatus = getImageSaveStatus(imageSaveResult, imageSaveError);
        const nextInvoice = createFreshInvoice(
          getInvoiceResetSettings(settings, businessType),
          company,
          paymentMethods,
          staffCode,
          businessType,
        );
        const blankInvoice = { ...nextInvoice, invoiceNumber: "" };
        invoiceRef.current = blankInvoice;
        setInvoice(blankInvoice);
        setInvoiceReady(false);
        setInvoiceReadyError(
          "The invoice was saved, but the next number could not be loaded. Refresh this page before creating another invoice.",
        );
        toast.error(
          `Invoice saved to history.${imageStatus} The next invoice number could not be updated: ${
            error instanceof Error ? error.message : "Unknown error"
          }`,
        );
        return;
      }
      if (imageSaveError) {
        toast.error(`Invoice saved to history.${getImageSaveStatus(null, imageSaveError)}`);
      } else if (imageSaveResult?.action === "shared") {
        toast.success(
          "Invoice saved to history and shared. Choose Save Image in the share sheet to add it to Photos.",
        );
      } else if (imageSaveResult?.action === "manual-save") {
        toast.success(
          "Invoice saved to history and image download started. Use Share / Save to Photos if it does not appear in Gallery.",
        );
      } else if (imageSaveResult?.action === "cancelled") {
        toast.success("Invoice saved to history. Image sharing was canceled.");
      } else {
        toast.success("Invoice saved to history and image downloaded.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background lg:h-screen lg:flex-row lg:overflow-hidden">
      {/* Left: editor form */}
      <div
        className={`no-print w-full border-b border-border bg-card p-4 sm:p-6 lg:w-[380px] lg:min-w-[380px] lg:border-b-0 lg:border-r lg:overflow-y-auto lg:p-8 xl:w-[420px] xl:min-w-[420px] ${view === "history" ? "hidden" : ""}`}
      >
        <div className="mb-6 flex items-center justify-between gap-3 sm:mb-8">
          <h1 className="truncate text-lg font-bold text-card-foreground sm:text-xl">
            {businessType === "cargo" ? "Cargo Invoice Generator" : "Liquor Invoice Generator"}
          </h1>
          <div className="flex shrink-0 gap-2">
            <Button
              variant={view === "history" ? "default" : "outline"}
              size="sm"
              className="shrink-0"
              onClick={() => setView((v) => (v === "history" ? "editor" : "history"))}
            >
              <History className="mr-2 h-3.5 w-3.5" /> History
            </Button>
            {isAdminQuery.data ? (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings className="mr-2 h-3.5 w-3.5" /> Settings
              </Button>
            ) : null}
          </div>
        </div>
        <div className="mb-4 rounded-md bg-muted px-3 py-2 text-sm">
          <div>
            Made for: <span className="font-semibold capitalize">{businessType}</span>
          </div>
          <div>
            Staff code:{" "}
            <span className="font-mono font-semibold">
              {staffCodeQuery.data ||
                (staffCodeQuery.isLoading
                  ? "Loading…"
                  : staffCodeQuery.isError
                    ? "Unavailable"
                    : "Not assigned")}
            </span>
          </div>
        </div>
        {staffCodeQuery.isSuccess && !staffCodeQuery.data ? (
          <p role="alert" className="mb-4 text-sm text-destructive">
            Ask an administrator to assign your staff code before saving invoices.
          </p>
        ) : null}
        {!invoiceReady ? (
          <p
            role={invoiceSetupError ? "alert" : "status"}
            className={`mb-4 text-sm ${invoiceSetupError ? "text-destructive" : "text-muted-foreground"}`}
          >
            {invoiceSetupError
              ? `${invoiceSetupError} Refresh the page before saving or exporting.`
              : "Loading invoice number and settings…"}
          </p>
        ) : null}

        <div className="space-y-8">
          {/* General Info */}
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              General Info
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Invoice Number</Label>
                <Input
                  value={invoice.invoiceNumber}
                  onChange={(e) => {
                    invoiceNumberSourceRef.current = "manual";
                    invoiceNumberRefreshRef.current += 1;
                    setInvoiceNumberUpdateNote(null);
                    set("invoiceNumber", e.target.value);
                  }}
                  disabled={!invoiceReady || saving}
                  placeholder={invoiceReady ? undefined : "Loading invoice number…"}
                  aria-invalid={duplicateInvoiceNumber || invoiceNumberQuery.isError}
                  aria-describedby={
                    duplicateInvoiceNumber || invoiceNumberQuery.isError
                      ? "invoice-number-error"
                      : undefined
                  }
                  className={`h-10 ${duplicateInvoiceNumber || invoiceNumberQuery.isError ? "border-destructive focus-visible:ring-destructive" : ""}`}
                />
                {duplicateInvoiceNumber || invoiceNumberQuery.isError ? (
                  <p id="invoice-number-error" role="alert" className="text-xs text-destructive">
                    {invoiceNumberCheckMessage}
                  </p>
                ) : normalizedInvoiceNumber && invoiceNumberQuery.isFetching ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    Checking invoice number…
                  </p>
                ) : null}
                {invoiceNumberUpdateNote ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    {invoiceNumberUpdateNote}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Invoice currency</Label>
                <Select
                  value={invoice.currency}
                  onValueChange={(v) =>
                    setInvoice((current) => updateInvoiceCurrency(current, v as Currency))
                  }
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_CODES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c} — {CURRENCIES[c].symbol}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {invoice.items.some((item) => item.inventoryProductId && item.unit === "bottle") ? (
                  <p className="text-xs text-muted-foreground">
                    Bottle rates use the MMK formula. Currency remains editable.
                  </p>
                ) : null}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Date</Label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 z-10 flex h-10 w-10 items-center justify-center"
                >
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                </span>
                <Input
                  id="invoice-date"
                  type="date"
                  value={invoice.date ?? ""}
                  onChange={(e) => set("date", e.target.value)}
                  className="h-10 pl-10"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Payment Status</Label>
              <Select
                value={invoice.paymentStatus ?? "unpaid"}
                onValueChange={(v) => set("paymentStatus", v as PaymentStatus)}
              >
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </section>

          {/* Parties */}
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Parties
            </h2>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Logo</Label>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-background">
                  {invoice.logoUrl ? (
                    <img
                      src={invoice.logoUrl}
                      alt="Business logo"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-lg font-bold text-muted-foreground/50">
                      {(invoice.fromName?.trim()?.[0] || "C").toUpperCase()}
                    </span>
                  )}
                </div>
                <Input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="h-10 flex-1 cursor-pointer text-xs file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-primary"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => set("logoUrl", String(reader.result));
                    reader.readAsDataURL(file);
                  }}
                />
                {invoice.logoUrl && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-muted-foreground"
                    onClick={() => set("logoUrl", "")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">From</Label>
              <Input
                placeholder="Your business name"
                value={invoice.fromName}
                onChange={(e) => set("fromName", e.target.value)}
                className="h-10"
              />
            </div>
            <Textarea
              placeholder="Address, email, phone, tax ID"
              rows={3}
              value={invoice.fromDetails}
              onChange={(e) => set("fromDetails", e.target.value)}
            />

            <div className="space-y-1.5 pt-2">
              <Label className="text-xs font-medium">Bill To</Label>
              <Input
                placeholder="Client name"
                value={invoice.toName}
                onChange={(e) => set("toName", e.target.value)}
                className="h-10"
              />
            </div>
            <Textarea
              placeholder="Client address & contact"
              rows={3}
              value={invoice.toDetails}
              onChange={(e) => set("toDetails", e.target.value)}
            />
          </section>

          {/* Line Items */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Line Items
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto px-2 py-1 text-xs font-semibold text-primary"
                disabled={invoice.items.length >= MAX_INVOICE_ITEMS}
                onClick={() =>
                  setInvoice((current) =>
                    current.items.length >= MAX_INVOICE_ITEMS
                      ? current
                      : {
                          ...current,
                          items: [
                            ...current.items,
                            {
                              id: uid(),
                              description: "",
                              quantity: 1,
                              unit: settings.defaultUnit,
                              rate: 0,
                              carryFeeRate: 0,
                              carryFeeCurrency: current.currency,
                            },
                          ],
                        },
                  )
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Add item
              </Button>
            </div>
            {invoice.items.length >= MAX_INVOICE_ITEMS && (
              <p role="status" className="text-xs text-muted-foreground">
                Maximum {MAX_INVOICE_ITEMS} items per invoice. Create another invoice for additional
                products.
              </p>
            )}
            {invoiceProductDescriptionError ? (
              <p role="alert" className="text-xs text-destructive">
                {invoiceProductDescriptionError}
              </p>
            ) : null}
            <div className="space-y-4">
              {invoice.items.map((item) => (
                <div key={item.id} className="rounded-xl border border-border bg-background p-4">
                  <div className="mb-3">
                    <div className="mt-1">
                      <InventoryProductPicker
                        value={item.inventoryProductId}
                        productName={item.productName}
                        sku={item.sku}
                        onSelect={(p) => {
                          const bottlePrice =
                            p.unit === "bottle"
                              ? calculateLiquorBottlePrice(
                                  p.cost_amount,
                                  inventoryDefaults.liquor_exchange_rate,
                                )
                              : null;
                          if (p.unit === "bottle" && bottlePrice === null) {
                            toast.error(
                              "Set the liquor exchange rate in Settings and add this product's cost to calculate its bottle price.",
                            );
                          }
                          setInvoice((current) => {
                            const currencyUpdated = updateInvoiceCurrency(
                              current,
                              p.unit === "bottle" ? "MMK" : current.currency,
                            );
                            const defaultRate =
                              p.unit === "bottle" ? (bottlePrice ?? 0) : safeNumber(p.cost_amount);
                            return {
                              ...currencyUpdated,
                              items: currencyUpdated.items.map((currentItem) =>
                                currentItem.id === item.id
                                  ? applyInventoryProductSelection(currentItem, p, defaultRate)
                                  : currentItem,
                              ),
                            };
                          });
                        }}
                      />
                    </div>
                  </div>
                  <Textarea
                    placeholder="Description — Myanmar or English, e.g. အဝတ်အထည် (Clothing)"
                    rows={2}
                    value={item.description}
                    onChange={(e) =>
                      updateItem(item.id, {
                        description: e.target.value,
                        descriptionEdited: true,
                      })
                    }
                    className="mb-3 min-h-0 resize-y border-0 bg-transparent px-0 text-sm font-medium shadow-none focus-visible:ring-0"
                  />

                  <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[70px_78px_1fr_auto]">
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Qty</Label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={item.quantity}
                        onChange={(e) =>
                          updateItem(item.id, { quantity: safeNumber(e.target.value) })
                        }
                        className="h-8"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Unit</Label>
                      <Select
                        value={item.unit ?? settings.defaultUnit}
                        onValueChange={(v) => updateItem(item.id, { unit: v as Unit })}
                      >
                        <SelectTrigger className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UNITS.map((u) => (
                            <SelectItem key={u} value={u}>
                              {u}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Rate</Label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={item.rate}
                        onChange={(e) => updateItem(item.id, { rate: safeNumber(e.target.value) })}
                        className="h-8"
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 justify-self-end text-muted-foreground"
                      onClick={() =>
                        setInvoice((p) => ({
                          ...p,
                          items: p.items.filter((i) => i.id !== item.id),
                        }))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-3 grid grid-cols-[1fr_auto] items-end gap-3">
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">
                        Carry fee / {item.unit ?? settings.defaultUnit}
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={item.carryFeeRate ?? 0}
                        onChange={(e) => updateItem(item.id, { carryFeeRate: e.target.value })}
                        className="h-8"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">
                        Carry fee currency
                      </Label>
                      <Select
                        value={item.carryFeeCurrency ?? invoice.currency}
                        onValueChange={(value) =>
                          updateItem(item.id, { carryFeeCurrency: value as Currency })
                        }
                      >
                        <SelectTrigger className="h-8 w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CURRENCY_CODES.map((code) => (
                            <SelectItem key={code} value={code}>
                              {code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <p className="mt-3 text-right text-sm font-semibold tabular-nums">
                    Goods:{" "}
                    {formatMoney(calculateLineTotal(item, invoice.currency), invoice.currency)}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Summary */}
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Summary
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Discount %</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={invoice.discount}
                  onChange={(e) => set("discount", safeNumber(e.target.value))}
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{settings.defaultTaxName || "Tax"} %</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={invoice.taxRate}
                  onChange={(e) => set("taxRate", safeNumber(e.target.value))}
                  className="h-10"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Shipping Fee</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={invoice.shippingFee}
                  onChange={(e) => set("shippingFee", safeNumber(e.target.value))}
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Delivery Fee</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={invoice.deliveryFee}
                  onChange={(e) => set("deliveryFee", safeNumber(e.target.value))}
                  className="h-10"
                />
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Order Fee</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={invoice.orderFee ?? 0}
                  onChange={(e) => set("orderFee", e.target.value)}
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Order fee currency</Label>
                <Select
                  value={invoice.orderFeeCurrency ?? invoice.currency}
                  onValueChange={(value) => set("orderFeeCurrency", value as Currency)}
                >
                  <SelectTrigger className="h-10 w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_CODES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2 border-t border-border pt-4 text-sm">
              {settings.showTotalKg && totals.hasKg && (
                <Row label="Total KG" value={`${formatQuantity(totals.totalKg)} kg`} />
              )}
              <Row label="Subtotal" value={formatMoney(totals.subtotal, invoice.currency)} />
              <Row label="Discount" value={`- ${formatMoney(totals.discount, invoice.currency)}`} />
              <Row
                label={settings.defaultTaxName || "Tax"}
                value={formatMoney(totals.tax, invoice.currency)}
              />
              <Row label="Shipping fee" value={formatMoney(totals.shipping, invoice.currency)} />
              <Row label="Delivery fee" value={formatMoney(totals.delivery, invoice.currency)} />
              {CURRENCY_CODES.filter((code) => totals.carryTotalsByCurrency[code] !== 0).map(
                (code) => (
                  <Row
                    key={`carry-fee-${code}`}
                    label={`Carry fee (${code})`}
                    value={formatMoney(totals.carryTotalsByCurrency[code], code)}
                  />
                ),
              )}
              {totals.orderFee > 0 && (
                <Row
                  label={`Order fee (${totals.orderFeeCurrency})`}
                  value={formatMoney(totals.orderFee, totals.orderFeeCurrency)}
                />
              )}
              {CURRENCY_CODES.filter(
                (code) => totals.currencyTotals[code] !== 0 || code === invoice.currency,
              ).map((code) => (
                <div
                  key={`total-${code}`}
                  className="flex items-center justify-between border-t border-border pt-3"
                >
                  <span className="font-semibold text-card-foreground">Total {code}</span>
                  <span className="text-lg font-bold tabular-nums text-primary">
                    {formatMoney(totals.currencyTotals[code], code)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Notes & Payment */}
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Notes & Payment
            </h2>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Payment Details</Label>
              <div className="flex gap-2">
                <Select
                  value={selectedPaymentMethod}
                  onValueChange={(id) => {
                    const method = paymentMethods.find((item) => item.id === id && item.active);
                    if (method) set("paymentDetails", formatPaymentMethod(method));
                  }}
                >
                  <SelectTrigger className="h-10 min-w-0 flex-1">
                    <SelectValue placeholder="Choose a saved payment method" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">Manual / custom details</SelectItem>
                    {paymentMethods
                      .filter((method) => method.active)
                      .map((method) => (
                        <SelectItem key={method.id} value={method.id}>
                          {method.label} · {method.accountNumber}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {isAdminQuery.data ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0"
                    onClick={() => setPaymentMethodDialogOpen(true)}
                  >
                    <Plus className="mr-1 h-4 w-4" /> Add
                  </Button>
                ) : null}
              </div>
              {paymentMethodsQuery.isError && (
                <p className="text-xs text-destructive">
                  Could not load shared payment methods: {paymentMethodsQuery.error.message}
                </p>
              )}
              <Textarea
                rows={3}
                placeholder="Select a saved method or enter custom payment details"
                value={invoice.paymentDetails}
                onChange={(e) => set("paymentDetails", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Notes</Label>
              <Textarea
                rows={3}
                placeholder="Thanks for your business!"
                value={invoice.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            </div>
          </section>

          <Dialog open={paymentMethodDialogOpen} onOpenChange={setPaymentMethodDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add shared payment method</DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="payment-method-label">Payment method name</Label>
                  <Input
                    id="payment-method-label"
                    placeholder="KBZ Pay"
                    value={paymentMethodDraft.label}
                    onChange={(event) =>
                      setPaymentMethodDraft({ ...paymentMethodDraft, label: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="payment-account-name">Account holder</Label>
                  <Input
                    id="payment-account-name"
                    value={paymentMethodDraft.accountName}
                    onChange={(event) =>
                      setPaymentMethodDraft({
                        ...paymentMethodDraft,
                        accountName: event.target.value,
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="payment-account-number">Account number</Label>
                  <Input
                    id="payment-account-number"
                    value={paymentMethodDraft.accountNumber}
                    onChange={(event) =>
                      setPaymentMethodDraft({
                        ...paymentMethodDraft,
                        accountNumber: event.target.value,
                      })
                    }
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Payment methods are shared with all Admin and Staff accounts.
                </p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPaymentMethodDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={
                    addPaymentMethodMutation.isPending ||
                    !paymentMethodDraft.label.trim() ||
                    !paymentMethodDraft.accountName.trim() ||
                    !paymentMethodDraft.accountNumber.trim()
                  }
                  onClick={() =>
                    addPaymentMethodMutation.mutate({
                      id: crypto.randomUUID(),
                      ...paymentMethodDraft,
                      active: true,
                      isDefault: false,
                      sortOrder: paymentMethods.length,
                    })
                  }
                >
                  {addPaymentMethodMutation.isPending ? "Adding…" : "Add payment method"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            <Button
              onClick={downloadPdf}
              disabled={busy || saving || !invoiceReady || !canUseInvoiceNumber}
              className="h-11 w-full min-w-0 justify-center whitespace-nowrap px-2 text-sm font-semibold shadow-lg shadow-primary/10"
            >
              <Download className="mr-2 h-4 w-4" /> {busy ? "Preparing…" : "Download PDF"}
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full min-w-0 justify-center whitespace-nowrap px-2 text-sm font-semibold"
              disabled={saving || busy || !invoiceReady || !canUseInvoiceNumber}
              onClick={handleSave}
              title="Save invoice to history and prepare its image"
            >
              <Save className="mr-2 h-4 w-4" /> {saving ? "Saving…" : "Save"}
            </Button>

            <Button
              variant="outline"
              className="h-11 w-full min-w-0 justify-center"
              onClick={printInvoice}
              disabled={busy || saving || !invoiceReady || !canUseInvoiceNumber}
              aria-label="Print invoice"
              title="Print invoice"
            >
              <Printer className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* History view (replaces the editor/preview panes) */}
      {view === "history" && (
        <div className="no-print flex-1 overflow-y-auto bg-preview p-4 sm:p-6 lg:p-10">
          <HistoryPanel
            records={records}
            businessType={businessType}
            busy={busy}
            loading={historyLoading}
            error={historyError}
            onView={viewFromHistory}
            onEdit={editFromHistory}
            onDeleteRequest={(r) => setRecordToDelete(r)}
            onDownload={(r) => setDlRecord(r)}
            onBack={() => setView("editor")}
          />
        </div>
      )}

      {/* Hidden paper used to generate PDFs for history records */}
      {dlRecord && (
        <div className="invoice-print-root no-print" aria-hidden>
          <InvoicePaper ref={dlRef} invoice={dlRecord.invoice} settings={settings} />
        </div>
      )}

      {/* Right: live preview */}
      <div
        className={`no-print flex flex-1 items-start justify-center bg-preview p-4 sm:p-6 lg:overflow-y-auto lg:p-10 ${view === "history" ? "hidden" : ""}`}
      >
        <InvoicePreview
          invoice={invoice}
          settings={settings}
          onDownload={downloadPdf}
          busy={busy || saving || !invoiceReady}
          downloadDisabled={!canUseInvoiceNumber}
        />
      </div>

      {/* Off-screen full-length paper used for PDF export and printing */}
      <div id="invoice-print-root" className="invoice-print-root">
        <InvoicePaper ref={printRef} invoice={invoice} settings={settings} />
      </div>

      {isAdminQuery.data ? (
        <InvoiceSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          settings={settings}
          onSave={onSaveSettings}
        />
      ) : null}

      <AlertDialog open={!!recordToDelete} onOpenChange={() => setRecordToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove invoice{" "}
              <span className="font-semibold text-foreground">
                {recordToDelete?.invoice.invoiceNumber}
              </span>{" "}
              from history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setRecordToDelete(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={saving}
              onClick={async (e) => {
                e.preventDefault();
                const record = recordToDelete;
                if (!record) return;
                setSaving(true);
                const previousSuggestedNumber =
                  sequenceQuery.data === undefined
                    ? null
                    : formatNextInvoiceNumber(settings, businessType, sequenceQuery.data.number);
                try {
                  const res = await reverseInvoiceInventory(record.invoice);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  await removeFromHistory(record.id, record.invoice.businessType ?? businessType);
                  toast.success("The invoice has been deleted.");
                  setRecordToDelete(null);
                  try {
                    const nextNumberResult = await getNextAvailableInvoiceNumber();
                    qc.setQueryData(sequenceQueryKey, nextNumberResult);
                    const nextNumber = nextNumberResult.number;
                    if (previousSuggestedNumber) {
                      const nextSuggestedNumber = formatNextInvoiceNumber(
                        settings,
                        businessType,
                        nextNumber,
                      );
                      setInvoice((current) =>
                        normalizeInvoiceNumber(current.invoiceNumber) ===
                        normalizeInvoiceNumber(previousSuggestedNumber)
                          ? { ...current, invoiceNumber: nextSuggestedNumber }
                          : current,
                      );
                    }
                  } catch (error) {
                    toast.error(
                      `Invoice deleted, but the next number could not be refreshed: ${
                        error instanceof Error ? error.message : "Unknown error"
                      }`,
                    );
                  }
                } catch (error) {
                  toast.error(
                    error instanceof Error ? error.message : "Could not delete invoice history",
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <InvoiceImageFallbackDialog
        files={manualSavePages}
        invoiceNumber={manualSaveInvoiceNumber}
        onClose={() => {
          setManualSavePages(null);
          setManualSaveInvoiceNumber("");
        }}
      />
    </div>
  );
}

function getImageSaveStatus(
  result: Awaited<ReturnType<typeof generateInvoiceImage>> | null,
  error: unknown,
) {
  if (error) return " Its image could not be shared or downloaded.";
  if (result?.action === "shared") return " Its images were shared.";
  if (result?.action === "manual-save")
    return " Its image download started; use Share / Save to Photos if it does not appear in Gallery.";
  if (result?.action === "cancelled") return " Image sharing was canceled.";
  return " Its image was downloaded.";
}

function InvoiceImageFallbackDialog({
  files,
  invoiceNumber,
  onClose,
}: {
  files: File[] | null;
  invoiceNumber: string;
  onClose: () => void;
}) {
  const [images, setImages] = useState<{ name: string; url: string }[]>([]);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    const urls = (files ?? []).map((file) => ({ name: file.name, url: URL.createObjectURL(file) }));
    setImages(urls);
    return () => urls.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [files]);

  const downloadImages = () => {
    if (!files?.length) return;
    downloadInvoiceImageFiles(files);
    toast.success("Invoice image download started. Check Gallery, Photos, or Downloads.");
  };

  return (
    <Dialog open={files !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invoice image is ready</DialogTitle>
          <DialogDescription>
            If your browser did not save the image automatically, use Download image below. To save
            it to Photos, use Share / Save to Photos. Each invoice page is a separate PNG.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={!files?.length}
            onClick={downloadImages}
          >
            <Download className="mr-2 h-4 w-4" />
            {files && files.length > 1 ? "Download images" : "Download image"}
          </Button>
          <Button
            type="button"
            disabled={sharing || !files?.length}
            onClick={async () => {
              if (!files?.length) return;
              setSharing(true);
              try {
                await shareInvoiceImageFiles(files, invoiceNumber);
                toast.success("Share sheet opened. Choose Save Image to add a copy to Photos.");
              } catch (error) {
                if (error instanceof Error && error.name === "AbortError") return;
                toast.error(
                  error instanceof Error ? error.message : "Could not open the photo share sheet.",
                );
              } finally {
                setSharing(false);
              }
            }}
          >
            {sharing ? "Opening share sheet…" : "Share / Save to Photos"}
          </Button>
        </div>
        <div className="space-y-4">
          {images.map((image, index) => (
            <div key={image.name} className="space-y-2">
              <img
                src={image.url}
                alt={`Invoice page ${index + 1}`}
                className="mx-auto h-auto max-w-full rounded-md border"
              />
              <a
                href={image.url}
                download={image.name}
                className="block text-center text-sm font-medium text-primary underline underline-offset-4"
              >
                Download page {index + 1}
              </a>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums text-card-foreground">{value}</span>
    </div>
  );
}

function InvoicePreview({
  invoice,
  settings,
  onDownload,
  busy,
  downloadDisabled,
}: {
  invoice: Invoice;
  settings: InvoiceSettings;
  onDownload: () => void;
  busy: boolean;
  downloadDisabled: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [paperHeight, setPaperHeight] = useState(PAPER_H);

  useEffect(() => {
    const el = containerRef.current;
    const paper = paperRef.current;
    if (!el || !paper) return;
    const updateScale = () => setScale(Math.min(1, el.clientWidth / PAPER_W));
    const updateHeight = () => setPaperHeight(paper.offsetHeight);
    updateScale();
    updateHeight();
    const containerObserver = new ResizeObserver(updateScale);
    const paperObserver = new ResizeObserver(updateHeight);
    containerObserver.observe(el);
    paperObserver.observe(paper);
    return () => {
      containerObserver.disconnect();
      paperObserver.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className="w-full max-w-[800px]">
      <div className="mb-4 flex items-center justify-between gap-3 text-preview-foreground">
        <h2 className="truncate text-sm font-semibold">Live preview</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || downloadDisabled}
          className="shrink-0 border-preview-foreground/20 bg-preview-foreground/10 text-preview-foreground hover:bg-preview-foreground/20 hover:text-preview-foreground"
          onClick={onDownload}
        >
          <Download className="mr-2 h-3.5 w-3.5" /> PDF
        </Button>
      </div>

      <div className="rounded-2xl shadow-2xl" style={{ height: paperHeight * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}>
          <InvoicePaper ref={paperRef} invoice={invoice} settings={settings} />
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-preview-foreground/60">
        Long invoices continue onto additional A4 pages.
      </p>
    </div>
  );
}

type DateFilter = "all" | "today" | "yesterday" | "week" | "month" | "monthYear" | "custom";

const HONORIFICS = [
  { key: "u", label: "U / ဦး" },
  { key: "daw", label: "Daw / ဒေါ်" },
  { key: "ko", label: "Ko / ကို" },
  { key: "ma", label: "Ma / မ" },
] as const;

type HonorificKey = (typeof HONORIFICS)[number]["key"];

function matchesHonorific(name: string, key: HonorificKey) {
  const first = name.trim().split(/\s+/)[0];
  if (!first) return false;
  const lower = first.toLowerCase();
  switch (key) {
    case "u":
      return lower === "u" || first.startsWith("ဦး");
    case "daw":
      return lower === "daw" || first.startsWith("ဒေါ်");
    case "ko":
      return lower === "ko" || first.startsWith("ကို");
    case "ma":
      return lower === "ma" || first.startsWith("မ");
  }
  return false;
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function matchesDateFilter(
  iso: string,
  filter: DateFilter,
  customStart: string,
  customEnd: string,
  monthYear: string,
) {
  if (filter === "all") return true;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();

  if (filter === "today") return dayKey(d) === dayKey(now);
  if (filter === "yesterday") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return dayKey(d) === dayKey(y);
  }
  if (filter === "week") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - start.getDay());
    return d >= start;
  }
  if (filter === "month") {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  if (filter === "monthYear") {
    if (!monthYear) return true;
    const [y, m] = monthYear.split("-").map(Number);
    if (!y || !m || Number.isNaN(y) || Number.isNaN(m)) return false;
    return d.getFullYear() === y && d.getMonth() === m - 1;
  }
  // custom range (inclusive)
  if (customStart) {
    const s = new Date(`${customStart}T00:00:00`);
    if (d < s) return false;
  }
  if (customEnd) {
    const e = new Date(`${customEnd}T23:59:59.999`);
    if (d > e) return false;
  }
  return true;
}

function HistoryPanel({
  records,
  businessType,
  busy,
  loading,
  error,
  onView,
  onEdit,
  onDeleteRequest,
  onDownload,
  onBack,
}: {
  records: HistoryRecord[];
  businessType: InvoiceBusinessType;
  busy: boolean;
  loading: boolean;
  error: Error | null;
  onView: (r: HistoryRecord) => void;
  onEdit: (r: HistoryRecord) => void;
  onDeleteRequest: (r: HistoryRecord) => void;
  onDownload: (r: HistoryRecord) => void;
  onBack: () => void;
}) {
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [businessTypeFilter, setBusinessTypeFilter] = useState<InvoiceBusinessType | "all">(
    businessType,
  );
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [monthYear, setMonthYear] = useState("");
  const [person, setPerson] = useState<"all" | HonorificKey>("all");
  const [unitFilter, setUnitFilter] = useState("all");

  const typeRecords = useMemo(
    () =>
      records.filter(
        (record) =>
          businessTypeFilter === "all" ||
          (record.invoice.businessType ?? "cargo") === businessTypeFilter,
      ),
    [records, businessTypeFilter],
  );
  const filtered = useMemo(() => {
    return typeRecords
      .filter((r) =>
        matchesDateFilter(
          r.invoice.date || r.savedAt,
          dateFilter,
          customStart,
          customEnd,
          monthYear,
        ),
      )
      .filter((r) => person === "all" || matchesHonorific(r.invoice.toName || "", person))
      .filter(
        (r) => unitFilter === "all" || r.invoice.items.some((item) => item.unit === unitFilter),
      )
      .slice()
      .sort(
        (a, b) =>
          new Date(b.invoice.date || b.savedAt).getTime() -
          new Date(a.invoice.date || a.savedAt).getTime(),
      );
  }, [typeRecords, dateFilter, customStart, customEnd, monthYear, person, unitFilter]);

  const filtersActive =
    dateFilter !== "all" ||
    person !== "all" ||
    unitFilter !== "all" ||
    customStart !== "" ||
    customEnd !== "" ||
    monthYear !== "";

  const clearFilters = () => {
    setDateFilter("all");
    setCustomStart("");
    setCustomEnd("");
    setMonthYear("");
    setPerson("all");
    setUnitFilter("all");
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-6 flex items-center gap-3">
        <Button variant="outline" size="sm" className="shrink-0 bg-card" onClick={onBack}>
          <ArrowLeft className="mr-2 h-3.5 w-3.5" /> Back
        </Button>
        <h2 className="text-xl font-bold capitalize text-preview-foreground">
          {businessTypeFilter === "all" ? "All" : businessTypeFilter} Invoice History
        </h2>
      </div>

      <div
        role="group"
        aria-label="Filter invoice history by business"
        className="mb-5 inline-flex rounded-lg bg-card p-1 shadow-lg"
      >
        {(["all", "cargo", "liquor"] as const).map((type) => (
          <Button
            key={type}
            type="button"
            size="sm"
            variant={businessTypeFilter === type ? "default" : "ghost"}
            className="capitalize"
            aria-pressed={businessTypeFilter === type}
            onClick={() => setBusinessTypeFilter(type)}
          >
            {type === "all" ? "All" : type}
          </Button>
        ))}
      </div>

      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 bg-card p-3 text-sm text-destructive"
        >
          Could not load shared invoice history: {error.message}
        </p>
      ) : null}

      {/* Filters */}
      <div className="mb-6 grid grid-cols-1 gap-3 rounded-2xl bg-card p-4 shadow-lg sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Date</Label>
          <Select value={dateFilter} onValueChange={(v) => setDateFilter(v as DateFilter)}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="yesterday">Yesterday</SelectItem>
              <SelectItem value="week">This week</SelectItem>
              <SelectItem value="month">This month</SelectItem>
              <SelectItem value="monthYear">Pick a month</SelectItem>
              <SelectItem value="custom">Custom range</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Filter</Label>
          <Select value={person} onValueChange={(v) => setPerson(v as "all" | HonorificKey)}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {HONORIFICS.map((h) => (
                <SelectItem key={h.key} value={h.key}>
                  {h.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Unit</Label>
          <Select value={unitFilter} onValueChange={setUnitFilter}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All units</SelectItem>
              {UNITS.map((unit) => (
                <SelectItem key={unit} value={unit}>
                  {unit}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {dateFilter === "monthYear" && (
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Month</Label>
            <Input
              type="month"
              value={monthYear}
              onChange={(e) => setMonthYear(e.target.value)}
              className="h-10"
            />
          </div>
        )}
        {dateFilter === "custom" && (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Start date</Label>
              <Input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-10"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">End date</Label>
              <Input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-10"
              />
            </div>
          </>
        )}
        {filtersActive && (
          <div className="flex items-end">
            <Button variant="outline" size="sm" className="h-10" onClick={clearFilters}>
              <X className="mr-2 h-3.5 w-3.5" /> Clear filters
            </Button>
          </div>
        )}
      </div>

      {/* Records */}
      {loading ? (
        <p className="rounded-2xl bg-card p-10 text-center text-sm text-muted-foreground shadow-lg">
          Loading shared invoice history...
        </p>
      ) : error ? null : typeRecords.length === 0 ? (
        <p className="rounded-2xl bg-card p-10 text-center text-sm text-muted-foreground shadow-lg">
          No {businessTypeFilter === "all" ? "" : `${businessTypeFilter} `}invoice history yet.
        </p>
      ) : filtered.length === 0 ? (
        <p className="rounded-2xl bg-card p-10 text-center text-sm text-muted-foreground shadow-lg">
          No invoices found for the selected filters.
        </p>
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const t = computeTotals(r.invoice);
            return (
              <div
                key={r.id}
                className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-card-foreground">
                      {r.invoice.invoiceNumber}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        r.invoice.paymentStatus === "paid"
                          ? "bg-green-500/10 text-green-600"
                          : "bg-amber-500/10 text-amber-600"
                      }`}
                    >
                      {r.invoice.paymentStatus === "paid" ? "Paid" : "Unpaid"}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm text-muted-foreground">
                    {r.invoice.toName || "—"} · {formatDate(r.invoice.date)} ·{" "}
                    {CURRENCY_CODES.filter(
                      (code) => t.currencyTotals[code] !== 0 || code === r.invoice.currency,
                    )
                      .map((code) => formatMoneyWithCurrencyCode(t.currencyTotals[code], code))
                      .join(" · ")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.invoice.items
                      .map(
                        (item) =>
                          `${item.description || item.productName || "Item"}: ${formatQuantityWithUnit(item)}`,
                      )
                      .join(" · ")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Made by:{" "}
                    <span className="font-mono font-medium text-card-foreground">
                      {r.invoice.staffCode || "—"}
                    </span>
                    {" · "}Made for:{" "}
                    <span className="font-medium capitalize text-card-foreground">
                      {r.invoice.businessType ?? "unspecified"}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => onView(r)}>
                    <Eye className="mr-2 h-3.5 w-3.5" /> View
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => onEdit(r)}>
                    <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => onDownload(r)}>
                    <Download className="mr-2 h-3.5 w-3.5" /> PDF
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => onDeleteRequest(r)}
                  >
                    <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
