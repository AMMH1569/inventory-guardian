import { createFileRoute } from "@tanstack/react-router";

import { InvoiceMakerPage } from "@/components/invoice-maker/invoice-maker-page";

export const Route = createFileRoute("/_authenticated/liquor-invoice-maker")({
  head: () => ({
    meta: [
      { title: "Liquor Invoice — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Create, manage, print and download liquor invoices with inventory integration.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <InvoiceMakerPage businessType="liquor" />,
});
