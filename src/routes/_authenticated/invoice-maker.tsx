import { createFileRoute } from "@tanstack/react-router";

import { InvoiceMakerPage } from "@/components/invoice-maker/invoice-maker-page";

export const Route = createFileRoute("/_authenticated/invoice-maker")({
  head: () => ({
    meta: [
      { title: "Cargo Invoice — Air Cargo and Liquor Distribution" },
      {
        name: "description",
        content: "Create, manage, print and download cargo invoices with inventory integration.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <InvoiceMakerPage businessType="cargo" />,
});
