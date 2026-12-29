import { redirect } from "next/navigation";
import {
  getDashboardSession,
  isDashboardAuthConfigured,
} from "@/lib/security/dashboard-auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function DashboardLoginPage() {
  const session = await getDashboardSession();
  if (session) {
    redirect("/dashboard");
  }

  return <LoginForm configured={isDashboardAuthConfigured()} />;
}
