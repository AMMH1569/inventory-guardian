import { createFileRoute } from "@tanstack/react-router";
import { RefManagerPage } from "@/components/ref-manager";

export const Route = createFileRoute("/_authenticated/categories")({
  head: () => ({
    meta: [
      { title: "Categories — Air Cargo and Liquor Distribution" },
      { name: "description", content: "Create, rename and delete product categories." },
      { property: "og:title", content: "Categories — Air Cargo and Liquor Distribution" },
      { property: "og:description", content: "Manage the categories used to group products." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RefManagerPage
      table="categories"
      title="Categories"
      singular="Category"
      description="Groups used to organise your products. Deleting a category does not delete its products."
      auditPrefix="CATEGORY"
    />
  ),
});
