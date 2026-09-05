import { createFileRoute } from "@tanstack/react-router";
import { RefManagerPage } from "@/components/ref-manager";

export const Route = createFileRoute("/_authenticated/brands")({
  head: () => ({
    meta: [
      { title: "Brands — Inventory Management System" },
      { name: "description", content: "Create, rename and delete product brands." },
      { property: "og:title", content: "Brands — Inventory Management System" },
      { property: "og:description", content: "Manage the brands used to label products." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RefManagerPage
      table="brands"
      title="Brands"
      singular="Brand"
      description="Labels for the makers of your products. Deleting a brand does not delete its products."
      auditPrefix="BRAND"
    />
  ),
});
