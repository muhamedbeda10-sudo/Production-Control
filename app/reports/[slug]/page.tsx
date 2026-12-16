import { guardTab } from "@/lib/server/auth";
import { ReportScreen } from "@/components/report/ReportScreen";

// Reports (ADR 0107, #802, Beda 15-12): one tab per report, each a definition kept as data and drawn by ReportScreen.

export const dynamic = "force-dynamic";
type Search = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: `${slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())} — Reports — ATC` };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  await guardTab("/reports");
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return <ReportScreen slug={slug} sp={sp} />;
}
