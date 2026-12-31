import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, FileJson, Printer, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { getLocalDateString } from "@/lib/date";
import type { Database } from "@/integrations/supabase/types";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadBlob, formatDate, formatDateTime, money, toCsv } from "@/lib/inventory";
import { calculateCarryFeeTotal } from "@/lib/stock-fees";
import {
  CURRENCY_CODES,
  computeTotals,
  formatMoney,
  formatQuantityWithUnit,
  generateInvoicePdf,
  UNITS,
  type InvoiceBusinessType,
} from "@/lib/invoice-maker/invoice-pdf";
import { getInventoryProductUnit } from "@/lib/invoice-maker/units";
import { InvoicePaper } from "@/components/invoice-maker/invoice-paper";
import { useInvoiceSettings } from "@/lib/invoice-maker/invoice-settings";
import { useInvoiceHistory, type HistoryRecord } from "@/lib/invoice-maker/invoice-history";
import { reverseInvoiceInventory } from "@/lib/invoice-maker/inventory-sync";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({
    meta: [
      { title: "History — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content:
          "Complete inventory history filtered by date, month, shop, product, admin and payment status.",
      },
      { property: "og:title", content: "History — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Complete inventory movement history with filters." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: HistoryPage,
});

const ALL = "all";

type MovementUnitSource = Pick<
  Database["public"]["Tables"]["stock_movements"]["Row"],
  "source" | "source_reference" | "product_id" | "unit"
>;

function getMovementUnit(
  movement: MovementUnitSource,
  invoiceUnits: ReadonlyMap<string, ReadonlyMap<string, string>>,
  bottleProductIds: ReadonlySet<string>,
  currentProductUnit?: string,
  productCategory?: string,
  productName?: string,
) {
  if (movement.source === "invoice" && movement.source_reference) {
    const invoiceUnit = invoiceUnits.get(movement.source_reference)?.get(movement.product_id);
    if (invoiceUnit) return invoiceUnit;
  }
  if (
    bottleProductIds.has(movement.product_id) ||
    getInventoryProductUnit(currentProductUnit, productCategory, productName) === "bottle"
  ) {
    return "bottle";
  }
  return movement.unit;
}

function HistoryPage() {
  const {
    records: invoiceRecords,
    isLoading: invoicesLoading,
    error: invoicesError,
    remove,
  } = useInvoiceHistory("cargo");
  const { settings: invoiceSettings } = useInvoiceSettings();
  const [invoiceToView, setInvoiceToView] = useState<HistoryRecord | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<HistoryRecord | null>(null);
  const [invoiceToDownload, setInvoiceToDownload] = useState<HistoryRecord | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState(false);
  const invoicePdfRef = useRef<HTMLDivElement>(null);
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [shop, setShop] = useState(ALL);
  const [product, setProduct] = useState(ALL);
  const [admin, setAdmin] = useState(ALL);
  const [direction, setDirection] = useState(ALL);
  const [payment, setPayment] = useState(ALL);
  const [unit, setUnit] = useState(ALL);

  const movements = useQuery({
    queryKey: ["history"],
    queryFn: async () => {
      const [movementsRes, profilesRes, invoiceHistoryRes] = await Promise.all([
        supabase
          .from("stock_movements")
          .select("*, products(name, sku, unit, category:categories(name)), shops(name)")
          .order("movement_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(2000),
        supabase.from("profiles").select("id, email, full_name"),
        supabase.from("invoice_history").select("invoice_data"),
      ]);
      if (movementsRes.error) throw movementsRes.error;
      if (profilesRes.error) throw profilesRes.error;
      if (invoiceHistoryRes.error) throw invoiceHistoryRes.error;
      const byId = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));
      const paymentByReference = new Map<string, "PAID" | "UNPAID">();
      for (const { invoice_data: invoiceData } of invoiceHistoryRes.data ?? []) {
        if (typeof invoiceData !== "object" || invoiceData === null || Array.isArray(invoiceData))
          continue;
        const reference = invoiceData["inventoryReference"];
        if (typeof reference !== "string" || !reference) continue;
        paymentByReference.set(
          reference,
          invoiceData["paymentStatus"] === "paid" ? "PAID" : "UNPAID",
        );
      }
      return (movementsRes.data ?? []).map((m) => ({
        ...m,
        payment_status:
          m.source === "invoice" && m.source_reference
            ? (paymentByReference.get(m.source_reference) ?? m.payment_status)
            : m.payment_status,
        profiles: m.created_by ? (byId.get(m.created_by) ?? null) : null,
      }));
    },
  });

  const audits = useQuery({
    queryKey: ["audit-history"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data;
    },
  });

  const shops = useMemo(
    () =>
      Array.from(
        new Map(
          (movements.data ?? []).flatMap((m) => {
            if (m.shop_id && m.shops?.name) return [[m.shop_id, m.shops.name]];
            if (m.customer_name) return [[`customer:${m.customer_name}`, m.customer_name]];
            return [];
          }),
        ),
      ),
    [movements.data],
  );

  const products = useMemo(
    () =>
      Array.from(
        new Map(
          (movements.data ?? [])
            .filter((m) => m.products?.name)
            .map((m) => [m.product_id, m.products!.name]),
        ),
      ),
    [movements.data],
  );

  const admins = useMemo(
    () =>
      Array.from(
        new Set(
          (movements.data ?? [])
            .map((m) => (m.profiles as { email?: string } | null)?.email)
            .filter(Boolean) as string[],
        ),
      ),
    [movements.data],
  );

  const invoiceUnits = useMemo(() => {
    const unitsByReference = new Map<string, Map<string, string>>();
    const bottleProductIds = new Set<string>();
    for (const record of invoiceRecords) {
      const reference = record.invoice.inventoryReference;
      const unitsByProduct = reference ? new Map<string, string>() : null;
      for (const item of record.invoice.items) {
        if (item.inventoryProductId && item.unit) {
          unitsByProduct?.set(item.inventoryProductId, item.unit);
          if (record.invoice.businessType === "liquor" && item.unit === "bottle") {
            bottleProductIds.add(item.inventoryProductId);
          }
        }
      }
      if (reference && unitsByProduct) unitsByReference.set(reference, unitsByProduct);
    }
    return { byReference: unitsByReference, bottleProductIds };
  }, [invoiceRecords]);

  const rows = useMemo(() => {
    return (movements.data ?? []).filter((m) => {
      if (date && m.movement_date !== date) return false;
      if (month && !m.movement_date.startsWith(month)) return false;
      if (shop !== ALL) {
        if (shop.startsWith("customer:")) {
          if (m.customer_name !== shop.slice("customer:".length)) return false;
        } else if (m.shop_id !== shop) {
          return false;
        }
      }
      if (product !== ALL && m.product_id !== product) return false;
      if (
        unit !== ALL &&
        getMovementUnit(
          m,
          invoiceUnits.byReference,
          invoiceUnits.bottleProductIds,
          m.products?.unit,
          m.products?.category?.name,
          m.products?.name,
        ) !== unit
      )
        return false;
      if (direction !== ALL && m.direction !== direction) return false;
      if (payment !== ALL && m.payment_status !== payment) return false;
      if (admin !== ALL && (m.profiles as { email?: string } | null)?.email !== admin) return false;
      return true;
    });
  }, [movements.data, date, month, shop, product, unit, direction, payment, admin, invoiceUnits]);

  const exportRows = () =>
    rows.map((m) => ({
      date: m.movement_date,
      time: new Date(m.created_at).toLocaleTimeString(),
      admin: (m.profiles as { email?: string } | null)?.email ?? "",
      made_by: m.created_by_code ?? "",
      action: m.direction === "IN" ? "Stock In" : "Stock Out",
      product: m.products?.name ?? "",
      sku: m.products?.sku ?? "",
      quantity: m.quantity,
      unit: getMovementUnit(
        m,
        invoiceUnits.byReference,
        invoiceUnits.bottleProductIds,
        m.products?.unit,
        m.products?.category?.name,
        m.products?.name,
      ),
      direction: m.direction,
      shop: m.shops?.name ?? m.customer_name ?? "",
      currency: m.currency,
      unit_price: m.unit_price ?? "",
      carry_fee: m.carry_fee,
      carry_fee_total:
        m.direction === "IN"
          ? calculateCarryFeeTotal(m.quantity, m.carry_fee)
          : m.carry_fee,
      order_fee: m.order_fee,
      payment_status: m.payment_status ?? "",
      note: m.note ?? "",
      voided: m.deleted_at ? "yes" : "no",
    }));

  const reset = () => {
    setDate("");
    setMonth("");
    setShop(ALL);
    setProduct(ALL);
    setUnit(ALL);
    setAdmin(ALL);
    setDirection(ALL);
    setPayment(ALL);
  };

  useEffect(() => {
    if (!invoiceToDownload) return;
    const node = invoicePdfRef.current;
    if (!node) return;
    let cancelled = false;
    (async () => {
      try {
        await generateInvoicePdf(node, invoiceToDownload.invoice);
      } catch (error) {
        console.error("Invoice history PDF export failed", error);
        if (!cancelled) toast.error("Could not export this invoice PDF. Please try again.");
      } finally {
        if (!cancelled) setInvoiceToDownload(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invoiceToDownload]);

  const deleteInvoice = async (record: HistoryRecord) => {
    setDeletingInvoice(true);
    try {
      const reversed = await reverseInvoiceInventory(record.invoice);
      if (!reversed.ok) {
        toast.error(reversed.error);
        return;
      }
      const businessType: InvoiceBusinessType = record.invoice.businessType ?? "cargo";
      await remove(record.id, businessType);
      setInvoiceToDelete(null);
      toast.success("The invoice has been deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete invoice history");
    } finally {
      setDeletingInvoice(false);
    }
  };

  return (
    <>
      <PageHeader
        title="History"
        description="Every inventory event, with the staff code of the person who recorded it."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  toCsv(exportRows()),
                  `history-${getLocalDateString()}.csv`,
                  "text/csv",
                )
              }
            >
              <Download className="size-4" /> CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  JSON.stringify(exportRows(), null, 2),
                  `history-${getLocalDateString()}.json`,
                  "application/json",
                )
              }
            >
              <FileJson className="size-4" /> JSON
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
          </>
        }
      />

      <Tabs defaultValue="movements">
        <TabsList className="mb-4">
          <TabsTrigger value="movements">Stock movements</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
          <TabsTrigger value="invoices">Invoices</TabsTrigger>
        </TabsList>

        <TabsContent value="movements">
          <div className="panel mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label className="mb-1.5 block text-xs">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Month</Label>
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Shop or customer</Label>
              <Select value={shop} onValueChange={setShop}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All recipients</SelectItem>
                  {shops.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Product</Label>
              <Select value={product} onValueChange={setProduct}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All products</SelectItem>
                  {products.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Unit</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All units</SelectItem>
                  {UNITS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Admin</Label>
              <Select value={admin} onValueChange={setAdmin}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All admins</SelectItem>
                  {admins.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Direction</Label>
              <Select value={direction} onValueChange={setDirection}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>IN and OUT</SelectItem>
                  <SelectItem value="IN">IN only</SelectItem>
                  <SelectItem value="OUT">OUT only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Payment</Label>
              <Select value={payment} onValueChange={setPayment}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any</SelectItem>
                  <SelectItem value="PAID">PAID</SelectItem>
                  <SelectItem value="UNPAID">UNPAID</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button variant="outline" className="w-full" onClick={reset}>
                Clear filters
              </Button>
            </div>
          </div>

          <div className="panel overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Made by</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead>Shop</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id} className={m.deleted_at ? "line-through opacity-60" : ""}>
                    <TableCell>{formatDate(m.movement_date)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {new Date(m.created_at).toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {m.created_by_code ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.direction === "IN" ? "default" : "secondary"}>
                        {m.direction}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium">{m.products?.name ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      {m.direction === "IN" ? "+" : "−"}
                      {m.quantity}{" "}
                      {getMovementUnit(
                        m,
                        invoiceUnits.byReference,
                        invoiceUnits.bottleProductIds,
                        m.products?.unit,
                        m.products?.category?.name,
                        m.products?.name,
                      )}
                    </TableCell>
                    <TableCell>{m.shops?.name ?? m.customer_name ?? "—"}</TableCell>
                    <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                    <TableCell>
                      {m.payment_status ? (
                        <Badge variant={m.payment_status === "PAID" ? "default" : "destructive"}>
                          {m.payment_status}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-muted-foreground">
                      {m.note ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                      No records match these filters.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{rows.length} records</p>
        </TabsContent>

        <TabsContent value="audit">
          <div className="panel overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Admin</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Area</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(audits.data ?? []).map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{formatDateTime(a.created_at)}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {a.actor_email ?? "system"}
                    </TableCell>
                    <TableCell className="font-medium">{a.action}</TableCell>
                    <TableCell className="text-muted-foreground">{a.entity}</TableCell>
                  </TableRow>
                ))}
                {(audits.data ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                      No activity recorded yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="invoices">
          {invoicesError ? (
            <p
              role="alert"
              className="mb-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
            >
              Could not load invoice history: {invoicesError.message}
            </p>
          ) : null}
          <div className="panel overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice number</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Customer name</TableHead>
                  <TableHead>Business</TableHead>
                  <TableHead>Item quantities</TableHead>
                  <TableHead>Currency &amp; total</TableHead>
                  <TableHead>Staff code</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoicesLoading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                      Loading invoices…
                    </TableCell>
                  </TableRow>
                ) : invoiceRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                      No invoices saved yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  invoiceRecords.map((record) => {
                    const businessType = record.invoice.businessType ?? "cargo";
                    const totals = computeTotals(record.invoice);
                    return (
                      <TableRow key={record.id}>
                        <TableCell className="font-medium">
                          {record.invoice.invoiceNumber || "—"}
                        </TableCell>
                        <TableCell>{formatDate(record.invoice.date || record.savedAt)}</TableCell>
                        <TableCell>{record.invoice.toName || "—"}</TableCell>
                        <TableCell>
                          <Badge variant={businessType === "cargo" ? "default" : "secondary"}>
                            {businessType === "cargo" ? "Cargo" : "Liquor"}
                          </Badge>
                        </TableCell>
                        <TableCell className="min-w-48">
                          {record.invoice.items
                            .map(
                              (item) =>
                                `${item.description || item.productName || "Item"}: ${formatQuantityWithUnit(item)}`,
                            )
                            .join(" · ")}
                        </TableCell>
                        <TableCell>
                          {CURRENCY_CODES.filter(
                            (code) =>
                              totals.currencyTotals[code] !== 0 ||
                              code === record.invoice.currency,
                          )
                            .map((code) => formatMoney(totals.currencyTotals[code], code))
                            .join(" · ")}
                        </TableCell>
                        <TableCell className="font-mono">
                          {record.invoice.staffCode || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              record.invoice.paymentStatus === "paid" ? "default" : "destructive"
                            }
                          >
                            {record.invoice.paymentStatus === "paid" ? "Paid" : "Unpaid"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`View invoice ${record.invoice.invoiceNumber}`}
                              onClick={() => setInvoiceToView(record)}
                            >
                              <Eye className="size-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`Download PDF for invoice ${record.invoice.invoiceNumber}`}
                              disabled={invoiceToDownload !== null}
                              onClick={() => setInvoiceToDownload(record)}
                            >
                              <Download className="size-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive hover:text-destructive"
                              aria-label={`Delete invoice ${record.invoice.invoiceNumber}`}
                              onClick={() => setInvoiceToDelete(record)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      <Dialog
        open={invoiceToView !== null}
        onOpenChange={(open) => !open && setInvoiceToView(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Invoice {invoiceToView?.invoice.invoiceNumber}</DialogTitle>
            <DialogDescription>Saved invoice details and printable layout.</DialogDescription>
          </DialogHeader>
          {invoiceToView ? (
            <div className="overflow-x-auto">
              <InvoicePaper invoice={invoiceToView.invoice} settings={invoiceSettings} />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={invoiceToDelete !== null}
        onOpenChange={(open) => !open && !deletingInvoice && setInvoiceToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete invoice?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes invoice{" "}
              <span className="font-semibold text-foreground">
                {invoiceToDelete?.invoice.invoiceNumber}
              </span>{" "}
              from history and reverses its inventory changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingInvoice}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletingInvoice}
              onClick={(event) => {
                event.preventDefault();
                if (invoiceToDelete) void deleteInvoice(invoiceToDelete);
              }}
            >
              {deletingInvoice ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {invoiceToDownload ? (
        <div className="invoice-print-root no-print" aria-hidden>
          <InvoicePaper
            ref={invoicePdfRef}
            invoice={invoiceToDownload.invoice}
            settings={invoiceSettings}
            mode="print"
          />
        </div>
      ) : null}
    </>
  );
}
