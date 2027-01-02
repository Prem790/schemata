import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";
import { AuthAside } from "@/components/landing/AuthAside";

// The map beside the form follows the live one.
export const revalidate = 600;
export const metadata: Metadata = { title: "Sign up" };

export default function SignupPage() {
  return <AuthCard initial="signup" aside={<AuthAside />} />;
}
