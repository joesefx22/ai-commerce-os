import { DEFAULT_CLIENT_ID, isValidBrandId, normalizeBrandId } from "@/lib/brands/registry";
import { loadDashboardOverview } from "@/lib/ops/dashboard-data";
import { requireDashboardSession } from "@/lib/security/dashboard-auth";
import DashboardShell from "./_components/DashboardShell";

export const dynamic = "force-dynamic";

interface DashboardPageProps {
  searchParams: Promise<{ brand?: string | string[] }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  await requireDashboardSession({ mode: "redirect" });

  const resolvedParams = await searchParams;
  const rawBrand = Array.isArray(resolvedParams.brand)
    ? resolvedParams.brand[0]
    : resolvedParams.brand;
  const candidate = normalizeBrandId(rawBrand);
  const brandId = isValidBrandId(candidate) ? candidate : DEFAULT_CLIENT_ID;

  const overview = await loadDashboardOverview(brandId, { includeHealth: false });

  return <DashboardShell initialData={overview} />;
}
