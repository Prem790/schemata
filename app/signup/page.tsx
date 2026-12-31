import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";
import { AuthAside } from "@/components/landing/AuthAside";

export const metadata: Metadata = { title: "Sign up" };

export default function SignupPage() {
  return <AuthCard initial="signup" aside={<AuthAside />} />;
}
