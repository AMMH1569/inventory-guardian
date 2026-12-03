import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Archive, Pencil, Plus, Undo2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, logAudit, money, type Shop } from "@/lib/inventory";

export const Route = createFileRoute("/_authenticated/shops")({
  head: () => ({
    meta: [
      { title: "Shops — Air Cargo and Liquor Distribution" },
      { name: "description", content: "Manage shops and review the stock sent to each one." },
      { property: "og:title", content: "Shops — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Manage shops and their outgoing stock history." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ShopsPage,
});

type ShopForm = { id?: string; name: string; contact: string; address: string; note: string };
const emptyShop: ShopForm = { name: "", contact: "", address: "", note: "" };

function ShopsPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState<ShopForm | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Shop | null>(null);
  const [selected, setSelected] = useState<Shop | null>(null);

  const shops = useQuery({
    queryKey: ["shops"],
    queryFn: async () => {
      const { data, error } = await supabase.from("shops").select("*").order("name");
      if (error) throw error;
      return data as Shop[];
    },
  });

  const shopHistory = useQuery({
    queryKey: ["shop-history", selected?.id],
    enabled: !!selected,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_movements")
        .select("*, products(name, sku)")
        .eq("shop_id", selected!.id)
        .is("deleted_at", null)
        .order("movement_date", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const save = useMutation({
    mutationFn: async (values: ShopForm) => {
      const payload = {
        name: values.name.trim(),
        contact: values.contact.trim() || null,
        address: values.address.trim() || null,
        note: values.note.trim() || null,
      };
      if (!payload.name) throw new Error("Shop name is required");
      if (values.id) {
        const { error } = await supabase.from("shops").update(payload).eq("id", values.id);
        if (error) throw error;
        await logAudit("SHOP_UPDATED", "shops", values.id, { name: payload.name });
      } else {
        const { data: user } = await supabase.auth.getUser();
        const { data, error } = await supabase
          .from("shops")
          .insert({ ...payload, created_by: user.user?.id ?? null })
          .select("id")
          .single();
        if (error) throw error;
        await logAudit("SHOP_CREATED", "shops", data.id, { name: payload.name });
      }
    },
    onSuccess: () => {
      toast.success("Shop saved");
      setForm(null);
      qc.invalidateQueries({ queryKey: ["shops"] });
      qc.invalidateQueries({ queryKey: ["shops-active"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const archive = useMutation({
    mutationFn: async ({ shop, restore }: { shop: Shop; restore: boolean }) => {
      const { error } = await supabase
        .from("shops")
        .update({ archived_at: restore ? null : new Date().toISOString() })
        .eq("id", shop.id);
      if (error) throw error;
      await logAudit(restore ? "SHOP_RESTORED" : "SHOP_ARCHIVED", "shops", shop.id, {
        name: shop.name,
      });
    },
    onSuccess: () => {
      toast.success("Shop updated");
      setArchiveTarget(null);
      qc.invalidateQueries({ queryKey: ["shops"] });
      qc.invalidateQueries({ queryKey: ["shops-active"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <PageHeader
        title="Shops"
        description="Every outgoing record is linked to a shop so you can track what each one received."
        actions={
          <Button size="sm" onClick={() => setForm({ ...emptyShop })}>
            <Plus className="size-4" /> Add shop
          </Button>
        }
      />

      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shop</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(shops.data ?? []).map((s) => (
              <TableRow key={s.id} className={s.archived_at ? "opacity-60" : ""}>
                <TableCell className="font-medium">{s.name}</TableCell>
                <TableCell className="text-muted-foreground">{s.contact ?? "—"}</TableCell>
                <TableCell className="text-muted-foreground">{s.address ?? "—"}</TableCell>
                <TableCell>
                  {s.archived_at ? <Badge variant="secondary">Archived</Badge> : <Badge>Active</Badge>}
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(s.created_at)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="outline" onClick={() => setSelected(s)}>
                      History
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Edit shop"
                      onClick={() =>
                        setForm({
                          id: s.id,
                          name: s.name,
                          contact: s.contact ?? "",
                          address: s.address ?? "",
                          note: s.note ?? "",
                        })
                      }
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={s.archived_at ? "Restore shop" : "Archive shop"}
                      onClick={() => setArchiveTarget(s)}
                    >
                      {s.archived_at ? <Undo2 className="size-4" /> : <Archive className="size-4" />}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {(shops.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  No shops yet.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit shop" : "Add shop"}</DialogTitle>
            <DialogDescription>Shops are used when recording outgoing stock.</DialogDescription>
          </DialogHeader>
          {form ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate(form);
              }}
            >
              <div className="space-y-2">
                <Label>Shop name</Label>
                <Input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Contact</Label>
                <Input
                  value={form.contact}
                  onChange={(e) => setForm({ ...form, contact: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Address</Label>
                <Input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Note</Label>
                <Textarea
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  Save shop
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selected?.name} — outgoing history</DialogTitle>
            <DialogDescription>Everything sent to this shop.</DialogDescription>
          </DialogHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Payment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(shopHistory.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{formatDate(m.movement_date)}</TableCell>
                  <TableCell>{m.products?.name ?? "—"}</TableCell>
                  <TableCell className="text-right">{m.quantity}</TableCell>
                  <TableCell className="text-right">{money(m.unit_price, m.currency)}</TableCell>
                  <TableCell>
                    <Badge variant={m.payment_status === "PAID" ? "default" : "destructive"}>
                      {m.payment_status ?? "—"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {(shopHistory.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                    Nothing recorded for this shop yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!archiveTarget} onOpenChange={(o) => !o && setArchiveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {archiveTarget?.archived_at ? "Restore this shop?" : "Archive this shop?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Archiving hides the shop from new records. Nothing is deleted — its history stays
              available and it can be restored at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                archiveTarget &&
                archive.mutate({ shop: archiveTarget, restore: !!archiveTarget.archived_at })
              }
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
