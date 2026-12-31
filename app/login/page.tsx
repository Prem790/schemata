import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";
import { AuthAside } from "@/components/landing/AuthAside";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return <AuthCard initial="login" aside={<AuthAside />} />;
}
