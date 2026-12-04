import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { redirect } from "@tanstack/react-router";
import { toast } from "sonner";
import { ImageIcon, Mail, Plus, Trash2, Upload } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CURRENCIES, formatDate, logAudit } from "@/lib/inventory";
import {
  DEFAULT_BACKUP_SETTINGS,
  DEFAULT_COMPANY_SETTINGS,
  DEFAULT_INVENTORY_DEFAULTS,
  normalizeBackupSettings,
  normalizeCompanySettings,
  normalizeInventoryDefaults,
  saveSharedSettings,
  useSharedSettings,
} from "@/lib/shared-settings";
import {
  CURRENCIES as INVOICE_CURRENCIES,
  CURRENCY_CODES,
  UNITS,
  type Currency as InvoiceCurrency,
  type PaymentStatus,
  type Unit,
} from "@/lib/invoice-maker/invoice-pdf";
import {
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_SETTINGS,
  ENGLISH_FONTS,
  formatPaymentMethods,
  mergePaymentMethods,
  MYANMAR_FONTS,
  normalizeSettings,
  validateInvoiceSettings,
  type InvoiceSettings,
  type PaymentMethod,
} from "@/lib/invoice-maker/invoice-settings";
import {
  listInvoicePaymentMethods,
  saveInvoicePaymentMethods,
} from "@/lib/invoice-maker/payment-methods.functions";
import {
  createAccount,
  listAccounts,
  updateAccountRole,
  updateAccountStatus,
} from "@/lib/inventory.functions";
import { sendPasswordResetEmail } from "@/lib/password-reset";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/settings")({
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .eq("role", "admin")
      .limit(1);
    if (!roleRows?.length) throw redirect({ to: "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Settings — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Company details, backup retention and administrator accounts.",
      },
      { property: "og:title", content: "Settings — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Company details and backup retention settings." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const qc = useQueryClient();
  const runCreateAccount = useServerFn(createAccount);
  const runUpdateRole = useServerFn(updateAccountRole);
  const runUpdateStatus = useServerFn(updateAccountStatus);
  const runListPaymentMethods = useServerFn(listInvoicePaymentMethods);
  const runSavePaymentMethods = useServerFn(saveInvoicePaymentMethods);
  const settings = useSharedSettings();
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [accountForm, setAccountForm] = useState({
    email: "",
    password: "",
    fullName: "",
    staffCode: "",
    role: "staff" as "admin" | "staff",
  });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [company, setCompany] = useState(DEFAULT_COMPANY_SETTINGS);
  const [logoUploading, setLogoUploading] = useState(false);
  const [backup, setBackup] = useState(DEFAULT_BACKUP_SETTINGS);
  const [invoice, setInvoice] = useState(DEFAULT_SETTINGS);
  const [inventoryDefaults, setInventoryDefaults] = useState(DEFAULT_INVENTORY_DEFAULTS);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>(DEFAULT_PAYMENT_METHODS);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const accounts = useQuery({
    queryKey: ["accounts"],
    queryFn: () => listAccounts({}),
  });
  const paymentMethodsQuery = useQuery({
    queryKey: ["invoice-payment-methods"],
    queryFn: () => runListPaymentMethods({}),
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null));
  }, []);

  useEffect(() => {
    if (!settings.data) return;
    setCompany(normalizeCompanySettings(settings.data["company"]));
    setBackup(normalizeBackupSettings(settings.data["backup"]));
    setInvoice(normalizeSettings(settings.data["invoice_defaults"]));
    setInventoryDefaults(normalizeInventoryDefaults(settings.data["inventory_defaults"]));
  }, [settings.data]);

  useEffect(() => {
    if (paymentMethodsQuery.data?.length) {
      setPaymentMethods(mergePaymentMethods(paymentMethodsQuery.data));
    }
  }, [paymentMethodsQuery.data]);

  const save = useMutation({
    mutationFn: async () => {
      const cleanCompany = { ...company, name: company.name.trim() };
      if (!cleanCompany.name) throw new Error("Business name is required");
      if (cleanCompany.name.length > 200)
        throw new Error("Business name cannot exceed 200 characters");
      if (company.address.length > 500)
        throw new Error("Business address cannot exceed 500 characters");
      if (company.phone.length > 500)
        throw new Error("Invoice phone details cannot exceed 500 characters");
      if (company.email.length > 254)
        throw new Error("Business email cannot exceed 254 characters");
      if (company.tax_id.length > 100) throw new Error("Tax ID cannot exceed 100 characters");
      if (company.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(company.email))
        throw new Error("Enter a valid business email");
      if (
        company.logo_url &&
        !(
          (company.logo_url.startsWith("/") && !company.logo_url.startsWith("//")) ||
          /^https?:\/\/\S+$/i.test(company.logo_url)
        )
      )
        throw new Error("Logo URL must be a site path or an HTTP(S) URL");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(backup.schedule_time))
        throw new Error("Choose a valid daily backup time");
      if (
        !Number.isInteger(backup.retention_count) ||
        backup.retention_count < 1 ||
        backup.retention_count > 365
      )
        throw new Error("Backup retention must be between 1 and 365");
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: backup.timezone });
      } catch {
        throw new Error("Choose a valid backup timezone");
      }
      validateInvoiceSettings(invoice);
      if (
        !Number.isInteger(inventoryDefaults.product_min_stock) ||
        inventoryDefaults.product_min_stock < 0
      )
        throw new Error("Default minimum stock must be a whole number above or equal to zero");
      if (
        inventoryDefaults.liquor_exchange_rate !== null &&
        (!Number.isFinite(inventoryDefaults.liquor_exchange_rate) ||
          inventoryDefaults.liquor_exchange_rate <= 0)
      )
        throw new Error("Liquor exchange rate must be greater than zero");

      await saveSharedSettings({
        company: cleanCompany,
        backup,
        invoice_defaults: normalizeSettings(invoice),
        inventory_defaults: inventoryDefaults,
      });
      await logAudit("SETTINGS_UPDATED", "system_settings", null, { company, backup });
    },
    onSuccess: () => {
      toast.success("Settings saved");
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const savePaymentMethods = useMutation({
    mutationFn: () => runSavePaymentMethods({ data: paymentMethods }),
    onSuccess: () => {
      toast.success("Payment methods saved");
      qc.invalidateQueries({ queryKey: ["invoice-payment-methods"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const patchPaymentMethod = (id: string, patch: Partial<PaymentMethod>) => {
    setPaymentMethods((current) =>
      current.map((method) => (method.id === id ? { ...method, ...patch } : method)),
    );
  };

  const addPaymentMethod = () => {
    setPaymentMethods((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        label: "",
        accountName: "",
        accountNumber: "",
        active: true,
        isDefault: false,
        sortOrder: current.length,
      },
    ]);
  };

  const uploadCompanyLogo = async (file: File) => {
    const extensionByType: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    const extension = extensionByType[file.type];
    if (!extension) {
      toast.error("Choose a PNG, JPEG, or WebP image");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Logo image must be smaller than 5 MB");
      return;
    }

    setLogoUploading(true);
    try {
      const path = `${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage
        .from("company-logos")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from("company-logos").getPublicUrl(path);
      if (!data.publicUrl) throw new Error("Could not create a public link for the uploaded logo");
      setCompany((current) => ({ ...current, logo_url: data.publicUrl }));
      toast.success("Logo uploaded. Save settings to apply it to new invoices.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not upload the logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const createAccountMutation = useMutation({
    mutationFn: () =>
      runCreateAccount({
        data: {
          email: accountForm.email,
          password: accountForm.password,
          fullName: accountForm.fullName || undefined,
          staffCode: accountForm.staffCode,
          role: accountForm.role,
        },
      }),
    onSuccess: () => {
      toast.success("Account created");
      setAccountDialogOpen(false);
      setAccountForm({ email: "", password: "", fullName: "", staffCode: "", role: "staff" });
      qc.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Settings"
        description="Shared company, invoice, inventory, backup and account defaults."
      />

      {settings.isError ? (
        <p
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          Could not load shared settings: {settings.error.message}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold">Business profile</h2>
          <div className="space-y-2">
            <Label>Business name</Label>
            <Input
              value={company.name}
              onChange={(e) => setCompany({ ...company, name: e.target.value })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Invoice phone contacts</Label>
              <Textarea
                value={company.phone}
                rows={3}
                placeholder={
                  "U9 -------- 09 978 424242\nATOM -------- 09 761 424242\nMPT -------- 09 88 171 4242"
                }
                onChange={(e) => setCompany({ ...company, phone: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Add one phone contact per line. These lines appear below the business address.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={company.email}
                onChange={(e) => setCompany({ ...company, email: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Tax ID</Label>
              <Input
                value={company.tax_id}
                onChange={(e) => setCompany({ ...company, tax_id: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Base currency</Label>
              <Select
                value={company.base_currency}
                onValueChange={(v) =>
                  setCompany({ ...company, base_currency: v as (typeof CURRENCIES)[number] })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((currency) => (
                    <SelectItem key={currency} value={currency}>
                      {currency}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label>Address</Label>
            <Input
              value={company.address}
              onChange={(e) => setCompany({ ...company, address: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Business logo</Label>
            <div className="flex items-center gap-3">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-background">
                {company.logo_url ? (
                  <img
                    src={company.logo_url}
                    alt="Business logo preview"
                    className="size-full object-contain"
                  />
                ) : (
                  <ImageIcon className="size-6 text-muted-foreground" />
                )}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void uploadCompanyLogo(file);
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={logoUploading}
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload className="size-4" />
                  {logoUploading
                    ? "Uploading…"
                    : company.logo_url
                      ? "Change logo"
                      : "Choose from device"}
                </Button>
                {company.logo_url ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={logoUploading}
                    onClick={() => setCompany({ ...company, logo_url: "" })}
                  >
                    <Trash2 className="size-4" /> Remove
                  </Button>
                ) : null}
                <p className="w-full text-xs text-muted-foreground">
                  PNG, JPEG, or WebP · maximum 5 MB
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="panel space-y-4 p-5">
          <h2 className="text-sm font-semibold">Backup schedule</h2>
          <div className="flex items-center justify-between">
            <div>
              <Label>Automatic daily backups</Label>
              <p className="text-xs text-muted-foreground">
                Runs on a schedule and keeps several recovery points.
              </p>
            </div>
            <Switch
              checked={backup.auto_enabled}
              onCheckedChange={(v) => setBackup({ ...backup, auto_enabled: v })}
            />
          </div>
          <div className="space-y-2">
            <Label>Recovery points to keep</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={backup.retention_count}
              onChange={(e) => setBackup({ ...backup, retention_count: Number(e.target.value) })}
            />
            <p className="text-xs text-muted-foreground">
              Older automatic backups keep their record in the history, but their data copy is
              released once this many newer copies exist.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Daily backup time</Label>
              <Input
                type="time"
                value={backup.schedule_time}
                onChange={(e) => setBackup({ ...backup, schedule_time: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Timezone (IANA)</Label>
              <Input
                list="backup-timezones"
                value={backup.timezone}
                onChange={(e) => setBackup({ ...backup, timezone: e.target.value })}
                placeholder="Asia/Yangon"
              />
              <datalist id="backup-timezones">
                {[
                  "UTC",
                  "Asia/Yangon",
                  "Asia/Bangkok",
                  "Asia/Singapore",
                  "Asia/Kolkata",
                  "Asia/Tokyo",
                  "Europe/London",
                  "America/New_York",
                ].map((timezone) => (
                  <option key={timezone} value={timezone} />
                ))}
              </datalist>
            </div>
          </div>
        </div>

        <div className="panel space-y-4 p-5 xl:col-span-2">
          <h2 className="text-sm font-semibold">Invoice defaults</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Currency</Label>
              <Select
                value={invoice.defaultCurrency}
                onValueChange={(v) =>
                  setInvoice({ ...invoice, defaultCurrency: v as InvoiceCurrency })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCY_CODES.map((currency) => (
                    <SelectItem key={currency} value={currency}>
                      {currency} — {INVOICE_CURRENCIES[currency].symbol}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Unit</Label>
              <Select
                value={invoice.defaultUnit}
                onValueChange={(v) => setInvoice({ ...invoice, defaultUnit: v as Unit })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((unit) => (
                    <SelectItem key={unit} value={unit}>
                      {unit}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Invoice prefix</Label>
              <Input
                value={invoice.invoicePrefix}
                onChange={(e) => setInvoice({ ...invoice, invoicePrefix: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Number digits</Label>
              <Input
                type="number"
                min={1}
                max={10}
                value={invoice.invoiceNumberPadding}
                onChange={(e) =>
                  setInvoice({ ...invoice, invoiceNumberPadding: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Next cargo invoice number</Label>
              <Input
                type="number"
                min={1}
                value={invoice.nextCargoInvoiceNumber}
                onChange={(e) =>
                  setInvoice({ ...invoice, nextCargoInvoiceNumber: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Next liquor invoice number</Label>
              <Input
                type="number"
                min={1}
                value={invoice.nextLiquorInvoiceNumber}
                onChange={(e) =>
                  setInvoice({
                    ...invoice,
                    nextInvoiceNumber: Number(e.target.value),
                    nextLiquorInvoiceNumber: Number(e.target.value),
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Default payment status</Label>
              <Select
                value={invoice.defaultPaymentStatus}
                onValueChange={(v) =>
                  setInvoice({ ...invoice, defaultPaymentStatus: v as PaymentStatus })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Default tax name</Label>
              <Input
                value={invoice.defaultTaxName}
                onChange={(e) => setInvoice({ ...invoice, defaultTaxName: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Default tax rate (%)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={invoice.defaultTaxRate}
                onChange={(e) => setInvoice({ ...invoice, defaultTaxRate: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-2">
              <Label>Myanmar font</Label>
              <Select
                value={invoice.myanmarFont}
                onValueChange={(v) => setInvoice({ ...invoice, myanmarFont: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MYANMAR_FONTS.map((font) => (
                    <SelectItem key={font} value={font}>
                      {font}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>English font</Label>
              <Select
                value={invoice.englishFont}
                onValueChange={(v) => setInvoice({ ...invoice, englishFont: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENGLISH_FONTS.map((font) => (
                    <SelectItem key={font} value={font}>
                      {font}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Font size (px)</Label>
              <Input
                type="number"
                min={12}
                max={22}
                value={invoice.invoiceFontSize}
                onChange={(e) =>
                  setInvoice({ ...invoice, invoiceFontSize: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Accent color</Label>
              <Input
                type="color"
                className="h-10 p-1"
                value={invoice.accentColor}
                onChange={(e) => setInvoice({ ...invoice, accentColor: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Default invoice notes</Label>
            <Textarea
              value={invoice.defaultNotes}
              onChange={(e) => setInvoice({ ...invoice, defaultNotes: e.target.value })}
              rows={3}
            />
          </div>
          <div className="flex items-center justify-between rounded-md border p-3">
            <Label>Show total KG on invoices</Label>
            <Switch
              checked={invoice.showTotalKg}
              onCheckedChange={(v) => setInvoice({ ...invoice, showTotalKg: v })}
            />
          </div>
        </div>

        <div className="panel space-y-4 p-5 xl:col-span-2">
          <h2 className="text-sm font-semibold">Inventory defaults</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["stock_in_currency", "Stock In currency"],
                ["carry_fee_currency", "Carry fee currency"],
                ["order_fee_currency", "Order fee currency"],
                ["stock_out_currency", "Stock Out currency"],
                ["product_cost_currency", "Product cost currency"],
              ] as const
            ).map(([key, label]) => (
              <div className="space-y-2" key={key}>
                <Label>{label}</Label>
                <Select
                  value={inventoryDefaults[key]}
                  onValueChange={(value) =>
                    setInventoryDefaults({
                      ...inventoryDefaults,
                      [key]: value as (typeof CURRENCIES)[number],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((currency) => (
                      <SelectItem key={currency} value={currency}>
                        {currency}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
            <div className="space-y-2">
              <Label>Stock Out payment status</Label>
              <Select
                value={inventoryDefaults.stock_out_payment_status}
                onValueChange={(value) =>
                  setInventoryDefaults({
                    ...inventoryDefaults,
                    stock_out_payment_status: value as "PAID" | "UNPAID",
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UNPAID">Unpaid</SelectItem>
                  <SelectItem value="PAID">Paid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Default minimum stock</Label>
              <Input
                type="number"
                min={0}
                step={1}
                value={inventoryDefaults.product_min_stock}
                onChange={(e) =>
                  setInventoryDefaults({
                    ...inventoryDefaults,
                    product_min_stock: Number(e.target.value),
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Liquor exchange rate</Label>
              <Input
                type="number"
                min={0}
                step="any"
                value={inventoryDefaults.liquor_exchange_rate ?? ""}
                onChange={(e) =>
                  setInventoryDefaults({
                    ...inventoryDefaults,
                    liquor_exchange_rate: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
              <p className="text-xs text-muted-foreground">
                Bottle price = product cost × this rate + 100,000 MMK.
              </p>
            </div>
            <div className="space-y-2">
              <Label>New product status</Label>
              <Select
                value={inventoryDefaults.product_status}
                onValueChange={(value) =>
                  setInventoryDefaults({
                    ...inventoryDefaults,
                    product_status: value as "active" | "inactive",
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            These values are prefilled for new records; staff can change them for each transaction
            or product.
          </p>
        </div>

        <div className="panel space-y-4 p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Invoice payment methods</h2>
              <p className="text-xs text-muted-foreground">
                Enabled accounts are grouped by account name and number on new invoices. Use
                Display order to arrange the payment instruction lines.
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addPaymentMethod}>
              <Plus className="size-4" /> Add payment method
            </Button>
          </div>
          {paymentMethodsQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Could not load payment methods: {paymentMethodsQuery.error.message}
            </p>
          ) : null}
          <div className="space-y-3">
            {paymentMethods.map((method) => (
              <div
                key={method.id}
                className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_110px_110px]"
              >
                <Input
                  aria-label="Payment method name"
                  placeholder="Method name"
                  value={method.label}
                  onChange={(e) => patchPaymentMethod(method.id, { label: e.target.value })}
                />
                <Input
                  aria-label="Account name"
                  placeholder="Account name"
                  value={method.accountName}
                  onChange={(e) => patchPaymentMethod(method.id, { accountName: e.target.value })}
                />
                <Input
                  aria-label="Account number"
                  placeholder="Account number"
                  value={method.accountNumber}
                  onChange={(e) => patchPaymentMethod(method.id, { accountNumber: e.target.value })}
                />
                <div className="flex items-center gap-2">
                  <Switch
                    checked={method.active}
                    onCheckedChange={(active) => {
                      if (!active && method.isDefault) {
                        const next = paymentMethods.find(
                          (item) => item.id !== method.id && item.active,
                        );
                        if (next) patchPaymentMethod(next.id, { isDefault: true });
                      }
                      patchPaymentMethod(method.id, {
                        active,
                        isDefault: active ? method.isDefault : false,
                      });
                    }}
                  />
                  <Label>Enabled</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!method.active}
                    variant={method.isDefault ? "default" : "outline"}
                    onClick={() =>
                      setPaymentMethods((current) =>
                        current.map((item) => ({ ...item, isDefault: item.id === method.id })),
                      )
                    }
                  >
                    {method.isDefault ? "Default" : "Set default"}
                  </Button>
                  <Input
                    aria-label="Display order"
                    type="number"
                    min={0}
                    value={method.sortOrder}
                    onChange={(e) =>
                      patchPaymentMethod(method.id, { sortOrder: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <p className="text-xs font-medium">Default payment instruction preview</p>
            <p className="whitespace-pre-line text-sm text-muted-foreground">
              {formatPaymentMethods(paymentMethods.filter((method) => method.active))}
            </p>
          </div>
          <Button
            onClick={() => savePaymentMethods.mutate()}
            disabled={
              savePaymentMethods.isPending ||
              paymentMethodsQuery.isLoading ||
              paymentMethodsQuery.isError
            }
          >
            {savePaymentMethods.isPending ? "Saving payment methods…" : "Save payment methods"}
          </Button>
        </div>
      </div>

      <div className="mt-4">
        <Button
          onClick={() => save.mutate()}
          disabled={save.isPending || logoUploading || settings.isLoading || settings.isError}
        >
          {save.isPending ? "Saving…" : "Save all settings"}
        </Button>
      </div>

      <div className="panel mt-6 overflow-x-auto">
        <div className="flex items-center justify-between p-4">
          <h2 className="text-sm font-semibold">Accounts</h2>
          <Button size="sm" onClick={() => setAccountDialogOpen(true)}>
            Create account
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Staff Code</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(accounts.data ?? []).map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.full_name || "—"}</TableCell>
                <TableCell className="font-mono">{a.staff_code || "Unassigned"}</TableCell>
                <TableCell>{a.email}</TableCell>
                <TableCell>
                  <Badge>{a.role}</Badge>
                </TableCell>
                <TableCell>
                  <Badge variant={a.account_status === "disabled" ? "destructive" : "secondary"}>
                    {a.account_status}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(a.created_at)}</TableCell>
                <TableCell className="text-right">
                  {a.id === currentUserId ? (
                    <span className="text-xs text-muted-foreground">Current account</span>
                  ) : (
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            await sendPasswordResetEmail(a.email);
                            toast.success("Password reset email sent if the address is registered");
                          } catch (error) {
                            toast.error(
                              error instanceof Error ? error.message : "Could not send reset email",
                            );
                          }
                        }}
                      >
                        <Mail className="size-4" /> Reset password
                      </Button>
                      <Select
                        value={a.role}
                        onValueChange={async (role: "admin" | "staff") => {
                          try {
                            await runUpdateRole({ data: { userId: a.id, role } });
                            toast.success("Role updated");
                            qc.invalidateQueries({ queryKey: ["accounts"] });
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Could not update role");
                          }
                        }}
                      >
                        <SelectTrigger className="h-8 w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="staff">Staff</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const nextStatus =
                            a.account_status === "disabled" ? "active" : "disabled";
                          try {
                            await runUpdateStatus({ data: { userId: a.id, status: nextStatus } });
                            toast.success(
                              nextStatus === "disabled" ? "Account disabled" : "Account enabled",
                            );
                            qc.invalidateQueries({ queryKey: ["accounts"] });
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "Could not update status");
                          }
                        }}
                      >
                        {a.account_status === "disabled" ? "Enable" : "Disable"}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create account</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Full name</Label>
              <Input
                value={accountForm.fullName}
                onChange={(e) => setAccountForm({ ...accountForm, fullName: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Staff code</Label>
              <Input
                value={accountForm.staffCode}
                onChange={(e) =>
                  setAccountForm({ ...accountForm, staffCode: e.target.value.toUpperCase() })
                }
                placeholder="WW"
                maxLength={12}
                autoCapitalize="characters"
              />
              <p className="text-xs text-muted-foreground">
                Unique company identifier (2–12 letters, numbers, hyphens, or underscores).
              </p>
            </div>
            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                value={accountForm.email}
                onChange={(e) => setAccountForm({ ...accountForm, email: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                minLength={8}
                value={accountForm.password}
                onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select
                value={accountForm.role}
                onValueChange={(role: "admin" | "staff") =>
                  setAccountForm({ ...accountForm, role })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccountDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createAccountMutation.mutate()}
              disabled={
                createAccountMutation.isPending ||
                !accountForm.email ||
                !accountForm.staffCode.trim() ||
                accountForm.password.length < 8
              }
            >
              {createAccountMutation.isPending ? "Creating…" : "Create account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
