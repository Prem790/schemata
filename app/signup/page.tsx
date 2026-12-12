import type { Metadata } from "next";
import { AuthCard } from "@/components/AuthCard";

export const metadata: Metadata = { title: "Sign up · Schemata" };

export default function SignupPage() {
  return <AuthCard initial="signup" />;
}
