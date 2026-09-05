import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Boxes, ArrowDownToLine, ArrowUpFromLine, DatabaseBackup, History } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Inventory Management System — Stock, Shops & Protected Backups" },
      {
        name: "description",
        content:
          "Business inventory system for stock in, stock out, shops, multi-currency fees, payment status, full history and protected automatic backups.",
      },
      {
        property: "og:title",
        content: "Inventory Management System — Stock, Shops & Protected Backups",
      },
      {
        property: "og:description",
        content:
          "Track incoming and outgoing stock, shops, fees and payment status with recoverable backups.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const features = [
  { icon: ArrowDownToLine, title: "Stock In", text: "Quantities, currencies, carry and order fees." },
  { icon: ArrowUpFromLine, title: "Stock Out", text: "Shops, prices and paid / unpaid status." },
  { icon: History, title: "Full history", text: "Filter by date, month, shop, product or admin." },
  { icon: DatabaseBackup, title: "Protected backups", text: "Manual downloads and automatic recovery points." },
];

function Landing() {
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/dashboard", replace: true });
    });
  }, [navigate]);

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Boxes className="size-5" />
            </span>
            <span className="font-semibold">Inventory Management System</span>
          </div>
          <Button onClick={() => navigate({ to: "/auth" })}>Admin sign in</Button>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-16">
        <h1 className="max-w-2xl text-3xl font-semibold sm:text-4xl">
          Accurate stock, clear history, recoverable data.
        </h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          A dedicated inventory system for products, incoming and outgoing stock, shops, fees,
          payments and protected backups — with two administrator accounts sharing the same live
          business data.
        </p>
        <div className="mt-8">
          <Button size="lg" onClick={() => navigate({ to: "/auth" })}>
            Open the admin console
          </Button>
        </div>

        <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => (
            <div key={f.title} className="panel p-5">
              <f.icon className="size-5 text-primary" />
              <h2 className="mt-3 text-sm font-semibold">{f.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
