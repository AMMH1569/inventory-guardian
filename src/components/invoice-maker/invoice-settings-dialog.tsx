import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CURRENCIES,
  CURRENCY_CODES,
  UNITS,
  type Currency,
  type PaymentStatus,
  type Unit,
} from "@/lib/invoice-maker/invoice-pdf";
import {
  ENGLISH_FONTS,
  MYANMAR_FONTS,
  type InvoiceSettings,
} from "@/lib/invoice-maker/invoice-settings";

export function InvoiceSettingsDialog({
  open,
  onOpenChange,
  settings,
  onSave,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  settings: InvoiceSettings;
  onSave: (s: InvoiceSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setDraft(settings);
  }, [open, settings]);

  const set = <K extends keyof InvoiceSettings>(k: K, v: InvoiceSettings[K]) =>
    setDraft((p) => ({ ...p, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Admin Settings</DialogTitle>
          <DialogDescription>
            Defaults applied to newly created invoices and shared across staff accounts.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Invoice Settings
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Default Currency">
                <Select
                  value={draft.defaultCurrency}
                  onValueChange={(v) => set("defaultCurrency", v as Currency)}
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
              </Field>
              <Field label="Default Unit">
                <Select
                  value={draft.defaultUnit}
                  onValueChange={(v) => set("defaultUnit", v as Unit)}
                >
                  <SelectTrigger className="h-10">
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
              </Field>
              <Field label="Invoice Prefix">
                <Input
                  className="h-10"
                  value={draft.invoicePrefix}
                  onChange={(e) => set("invoicePrefix", e.target.value)}
                />
              </Field>
              <Field label="Number Digits">
                <Input
                  type="number"
                  min={1}
                  max={10}
                  className="h-10"
                  value={draft.invoiceNumberPadding}
                  onChange={(e) => set("invoiceNumberPadding", Number(e.target.value))}
                />
              </Field>
              <Field label="Next Cargo Invoice Number">
                <Input
                  type="number"
                  min={1}
                  className="h-10"
                  value={draft.nextCargoInvoiceNumber}
                  onChange={(e) => set("nextCargoInvoiceNumber", Number(e.target.value))}
                />
              </Field>
              <Field label="Next Liquor Invoice Number">
                <Input
                  type="number"
                  min={1}
                  className="h-10"
                  value={draft.nextLiquorInvoiceNumber}
                  onChange={(e) => set("nextLiquorInvoiceNumber", Number(e.target.value))}
                />
              </Field>
              <Field label="Default Payment Status">
                <Select
                  value={draft.defaultPaymentStatus}
                  onValueChange={(v) => set("defaultPaymentStatus", v as PaymentStatus)}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unpaid">Unpaid</SelectItem>
                    <SelectItem value="paid">Paid</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Default Tax Name">
                <Input
                  className="h-10"
                  value={draft.defaultTaxName}
                  onChange={(e) => set("defaultTaxName", e.target.value)}
                />
              </Field>
              <Field label="Default Tax Rate %">
                <Input
                  type="number"
                  min={0}
                  className="h-10"
                  value={draft.defaultTaxRate}
                  onChange={(e) => set("defaultTaxRate", Number(e.target.value))}
                />
              </Field>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <Label className="text-xs font-medium">Show Total KG on invoices</Label>
              <Switch checked={draft.showTotalKg} onCheckedChange={(v) => set("showTotalKg", v)} />
            </div>
            <Field label="Default Invoice Notes">
              <Textarea
                value={draft.defaultNotes}
                onChange={(e) => set("defaultNotes", e.target.value)}
                rows={3}
              />
            </Field>
          </section>

          <section className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Invoice Appearance
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Myanmar Font">
                <Select value={draft.myanmarFont} onValueChange={(v) => set("myanmarFont", v)}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MYANMAR_FONTS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="English Font">
                <Select value={draft.englishFont} onValueChange={(v) => set("englishFont", v)}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ENGLISH_FONTS.map((f) => (
                      <SelectItem key={f} value={f}>
                        {f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Invoice Font Size (px)">
                <Input
                  type="number"
                  min={12}
                  max={22}
                  className="h-10"
                  value={draft.invoiceFontSize}
                  onChange={(e) => set("invoiceFontSize", Number(e.target.value))}
                />
              </Field>
              <Field label="Accent Color">
                <Input
                  type="color"
                  className="h-10 p-1"
                  value={draft.accentColor}
                  onChange={(e) => set("accentColor", e.target.value)}
                />
              </Field>
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(draft);
                onOpenChange(false);
              } catch {
                // The caller reports the save failure.
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving…" : "Save settings"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      {children}
    </div>
  );
}
