import { ReportPage } from "@/components/new/report/ReportPage";
import { guardTab } from "@/lib/server/auth";

// Reports (ADR 0107) on Hadi (#1289, ADR 0134): each a definition kept as data and drawn by ReportPage.

export const dynamic = "force-dynamic";
type Search = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: `${slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())} — Report — ATC` };
}

export default async function Report({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  await guardTab("/new/reports");
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return <ReportPage slug={slug} sp={sp} />;
}
