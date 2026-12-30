import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
import { formatDate, logAudit } from "@/lib/inventory";

type Row = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
};

export function RefManagerPage({
  table,
  title,
  singular,
  description,
  auditPrefix,
}: {
  table: "categories" | "brands";
  title: string;
  singular: string;
  description: string;
  auditPrefix: string;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ id?: string; name: string; description: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);

  const list = useQuery({
    queryKey: [table],
    queryFn: async () => {
      const { data, error } = await supabase
        .from(table)
        .select("id, name, description, created_at")
        .order("name");
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const counts = useQuery({
    queryKey: [table, "usage"],
    queryFn: async () => {
      const column = table === "categories" ? "category_id" : "brand_id";
      const { data, error } = await supabase.from("products").select(column);
      if (error) throw error;
      const map: Record<string, number> = {};
      for (const row of (data ?? []) as unknown as Record<string, string | null>[]) {
        const key = row[column];
        if (key) map[key] = (map[key] ?? 0) + 1;
      }
      return map;
    },
  });

  const save = useMutation({
    mutationFn: async (values: { id?: string; name: string; description: string }) => {
      const name = values.name.trim();
      if (!name) throw new Error("Name is required");
      const payload = { name, description: values.description.trim() || null };
      if (values.id) {
        const { error } = await supabase.from(table).update(payload).eq("id", values.id);
        if (error) throw error;
        await logAudit(`${auditPrefix}_UPDATED`, table, values.id, { name });
      } else {
        const { data: user } = await supabase.auth.getUser();
        const { data, error } = await supabase
          .from(table)
          .insert({ ...payload, created_by: user.user?.id ?? null })
          .select("id")
          .single();
        if (error) throw error;
        await logAudit(`${auditPrefix}_CREATED`, table, data.id, { name });
      }
    },
    onSuccess: () => {
      toast.success(`${singular} saved`);
      setForm(null);
      qc.invalidateQueries({ queryKey: [table] });
      qc.invalidateQueries({ queryKey: ["refs"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (row: Row) => {
      const { data, error } = await supabase.from(table).delete().eq("id", row.id).select("id");
      if (error) throw error;
      if (!data.length) throw new Error("Delete not allowed or item not found");
      await logAudit(`${auditPrefix}_DELETED`, table, row.id, { name: row.name });
    },
    onSuccess: () => {
      toast.success(`${singular} deleted`);
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: [table] });
      qc.invalidateQueries({ queryKey: ["refs"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = list.data ?? [];

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button size="sm" onClick={() => setForm({ name: "", description: "" })}>
            <Plus className="size-4" /> Add {singular.toLowerCase()}
          </Button>
        }
      />

      <div className="panel overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{singular}</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Products</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell className="text-muted-foreground">{row.description ?? "—"}</TableCell>
                <TableCell className="text-right">{counts.data?.[row.id] ?? 0}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(row.created_at)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${row.name}`}
                      onClick={() =>
                        setForm({ id: row.id, name: row.name, description: row.description ?? "" })
                      }
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${row.name}`}
                      onClick={() => setDeleteTarget(row)}
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  Nothing here yet.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {form?.id ? `Edit ${singular.toLowerCase()}` : `Add ${singular.toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>Used to organise products in your catalogue.</DialogDescription>
          </DialogHeader>
          {form ? (
            <div className="space-y-3">
              <div>
                <Label className="mb-1.5 block text-xs">Name</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={`${singular} name`}
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Description (optional)</Label>
                <Textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              <X className="size-4" /> Cancel
            </Button>
            <Button
              disabled={save.isPending || !form?.name.trim()}
              onClick={() => form && save.mutate(form)}
            >
              <Check className="size-4" /> Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. Products using it stay in your catalogue and simply lose this
              label.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
              disabled={remove.isPending}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
