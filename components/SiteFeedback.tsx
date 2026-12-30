"use client";
import { useState, useRef } from "react";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

const FeedbackDialog = dynamic(() => import("./FeedbackDialog").then((m) => m.FeedbackDialog), { ssr: false });

/** "Feedback" as a text link, for the footer and the chat's sidebar. Signed-in people also have it in their menu. */
export function SiteFeedback({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={cn("rounded-sm", className)}>
        Feedback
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
