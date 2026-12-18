"use client";

import { AuthCard } from "./AuthCard";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

const COPY = {
  limit: {
    title: "You've used today's free designs",
    body: "Sign up free or log in to keep going. This chat is saved to your account and your last message runs straight away.",
  },
  save: {
    title: "Save this chat",
    body: "Sign up free or log in. This chat is saved to your account, and you get more designs every day.",
  },
} as const;

/** Sign-in inside the app, for guests: when the free designs run out, or to save the chat. */
export function SignInDialog({ reason, onClose }: { reason: "limit" | "save" | null; onClose: () => void }) {
  const copy = COPY[reason ?? "save"];
  return (
    <Dialog open={reason !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>
        <AuthCard initial="signup" embedded />
      </DialogContent>
    </Dialog>
  );
}
