import { redirect } from "next/navigation";
import { SignIn } from "@/components/pages/Door";
import { getCurrentUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export default async function NewSignInPage() {
  if (await getCurrentUser()) redirect("/");
  return <SignIn />;
}
