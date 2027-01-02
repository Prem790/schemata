import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";
import { AuthAside } from "@/components/landing/AuthAside";

// The map beside the form follows the live one.
export const revalidate = 600;
export const metadata: Metadata = { title: "Log in" };

export default function LoginPage() {
  return <AuthCard initial="login" aside={<AuthAside />} />;
}
