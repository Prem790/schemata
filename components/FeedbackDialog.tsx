"use client";
import { visitorHeaders } from "@/lib/analytics/client";
import { useState, useEffect } from "react";
import { CheckCircle2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTurnstile } from "@/components/Turnstile";

export function FeedbackDialog({ close }: { close: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          close();
        }}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
      >
        <FeedbackForm />
      </DialogContent>
    </Dialog>
  );
}

function FeedbackForm() {
  const [session, setSession] = useState<{
    signed: boolean;
    siteKey: string | null;
  }>();
  const [rating, rate] = useState<number>();
  const [message, write] = useState("");
  const [pending, wait] = useState(false);
  const [error, report] = useState("");
  const [done, finish] = useState(false);
  const { ref, getToken } = useTurnstile(session?.siteKey);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/feedback/general", { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        setSession(await r.json());
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          report("Feedback is unavailable. Close and reopen to try again.");
      });
    return () => ctrl.abort();
  }, []);
  if (done)
    return (
      <>
        <DialogHeader>
          <CheckCircle2 className="text-primary" size={30} />
          <DialogTitle>Thanks for your feedback</DialogTitle>
          <DialogDescription>Your message has been saved.</DialogDescription>
        </DialogHeader>
        <DialogClose asChild>
          <Button>Done</Button>
        </DialogClose>
      </>
    );
  return (
    <>
      <DialogHeader>
        <DialogTitle>Share feedback</DialogTitle>
        <DialogDescription>
          What worked well? What got in your way?
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid gap-4 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!session || pending || !message.trim()) return;
          const email =
            String(new FormData(e.currentTarget).get("email") ?? "").trim() ||
            undefined;
          wait(true);
          report("");
          try {
            const token = session.signed ? undefined : await getToken();
            if (session.siteKey && !token)
              return report("Verification failed. Please try again.");
            const response = await fetch("/api/feedback/general", {
              method: "POST",
              headers: {
                ...visitorHeaders(),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                rating,
                message,
                email,
                path: location.pathname,
                turnstile_token: token,
              }),
            });
            if (!response.ok) return report((await response.json()).error);
            finish(true);
          } catch {
            report("Could not send feedback. Please try again.");
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset disabled={pending}>
          <legend>
            How was your experience?{" "}
            <span className="text-muted-foreground">(optional)</span>
          </legend>
          <div className="mt-2 flex gap-2">
            {["😞", "🙁", "😐", "🙂", "😄"].map((face, i) => (
              <button
                key={face}
                type="button"
                aria-label={`Rate ${i + 1} out of 5`}
                aria-pressed={rating === i + 1}
                onClick={() => rate(rating === i + 1 ? undefined : i + 1)}
                className="h-11 flex-1 rounded-xl border text-xl transition-colors hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10"
              >
                {face}
              </button>
            ))}
          </div>
        </fieldset>
        <label>
          Message{" "}
          <span className="float-right text-xs text-muted-foreground">
            {message.length}/2000
          </span>
          <textarea
            autoFocus
            required
            disabled={pending}
            maxLength={2000}
            value={message}
            onChange={(e) => write(e.target.value)}
            rows={4}
            className="mt-2 block w-full rounded-lg border bg-transparent p-3"
            placeholder="Tell us what happened…"
          />
        </label>
        {session && !session.signed && (
          <label>
            Email (optional)
            <input
              type="email"
              name="email"
              autoComplete="email"
              maxLength={254}
              disabled={pending}
              className="mt-2 block w-full rounded-lg border bg-transparent p-2"
            />
          </label>
        )}
        <p className="break-all text-xs text-muted-foreground">
          Includes the page path
          {session?.signed ? " and your account email" : ""}. Please leave out
          secrets and private code.
        </p>
        {!session?.signed && <div ref={ref} />}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={!session || pending || !message.trim()}>
          {pending ? "Sending…" : "Send feedback"}
        </Button>
      </form>
    </>
  );
}
