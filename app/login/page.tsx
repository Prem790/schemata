import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return <AuthCard initial="login" />;
}
