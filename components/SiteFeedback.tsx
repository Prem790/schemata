"use client";
import { useState, useRef } from "react";
import dynamic from "next/dynamic";
import { MessageSquarePlus } from "lucide-react";

const FeedbackDialog = dynamic(
  () => import("./FeedbackDialog").then((m) => m.FeedbackDialog),
  { ssr: false },
);
export function SiteFeedback() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        type="button"
        title="Feedback"
        aria-label="Feedback"
        className="ml-auto inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary"
      >
        <MessageSquarePlus size={17} />
        <span className="hidden lg:inline">Feedback</span>
      </button>
      {open && (
        <FeedbackDialog
          close={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </>
  );
}
