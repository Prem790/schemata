import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";

export const metadata: Metadata = { title: "Log in · Schemata" };

export default function LoginPage() {
  return <AuthCard initial="login" />;
}
