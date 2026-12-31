import Link from "next/link";
import { StatusPage } from "@/components/StatusPage";
import { Button } from "@/components/ui/button";

/** Shown for a link that was turned off, belongs to a deleted chat, or never existed (all look the same). */
export default function SharedLinkNotFound() {
  return (
    <StatusPage title="This link isn't available" text="The person who made it may have turned it off, or part of the address is missing. Ask them for a new link.">
      <Button asChild className="h-11 px-5">
        <Link href="/">Go to the homepage</Link>
      </Button>
    </StatusPage>
  );
}
