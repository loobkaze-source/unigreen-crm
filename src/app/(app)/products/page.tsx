import { rows, fetchAllRes } from "@/lib/data";
import { ProductsView } from "./products-view";
import { requireFullAccess } from "@/lib/page-access";

export default async function ProductsPage() {
  const { supabase, org } = await requireFullAccess();

  const [productsRes, companiesRes] = await Promise.all([
    fetchAllRes(() =>
      supabase
        .from("products")
        .select("*")
        .eq("org_id", org.id)
        .order("name", { ascending: true })
        .order("id")
    ),
    // For the ลูกค้า (price list owner) picker and column.
    fetchAllRes(() =>
      supabase.from("companies").select("id, name").eq("org_id", org.id).order("name").order("id")
    ),
  ]);

  return (
    <ProductsView
      products={rows(productsRes)}
      companies={rows(companiesRes) as { id: string; name: string }[]}
    />
  );
}
