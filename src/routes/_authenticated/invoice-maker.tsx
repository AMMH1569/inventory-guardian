import { createFileRoute } from "@tanstack/react-router";

import { InvoiceMakerPage } from "@/components/invoice-maker/invoice-maker-page";

export const Route = createFileRoute("/_authenticated/invoice-maker")({
  head: () => ({
    meta: [
      { title: "Invoice Maker — Inventory Management System" },
      {
        name: "description",
        content: "Create, manage, print and download invoices with inventory integration.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: InvoiceMakerPage,
});
