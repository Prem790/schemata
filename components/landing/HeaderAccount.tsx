"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { identify } from "@/lib/analytics/client";
import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { AccountMenu as AccountMenuType } from "../AccountMenu";
import { Avatar } from "../Avatar";
import { FunnelLink } from "../FunnelLink";
import { useSession } from "../session";
import { Button } from "../ui/button";

/**
 * The account end of the header. Signed out: Log in, Sign up. Signed in: Go to chats, then the profile picture, which
 * opens the account menu. The width is held while the page is still asking, so nothing beside it moves.
 */
export function HeaderAccount({ user, next, className }: { user?: SessionUser | null; next?: string; className?: string }) {
  const path = usePathname();
  const back = encodeURIComponent(next ?? path ?? "/");
  const session = useSession(user !== undefined);
  const who = user !== undefined ? user : (session?.user ?? null);
  return (
    <div className={cn("flex h-11 min-w-[152px] shrink-0 items-center justify-end gap-1.5 sm:gap-2", className)}>
      {who ? (
        <>
          <Button asChild variant="secondary" className="max-sm:h-11">
            <Link href="/chat">Go to chats</Link>
          </Button>
          <Profile user={who} />
        </>
      ) : session?.historyEnabled === false ? (
        <Button asChild variant="secondary">
          <Link href="/chat">Open app</Link>
        </Button>
      ) : (
        <>
          <Button asChild variant="ghost" className="px-2.5 max-sm:h-11 sm:px-4">
            <Link href={`/login?next=${back}`}>Log in</Link>
          </Button>
          <Button asChild variant="secondary" className="max-sm:h-11">
            <FunnelLink intent="sign_up" href={`/signup?next=${back}`}>
              Sign up
            </FunnelLink>
          </Button>
        </>
      )}
    </div>
  );
}

/** The menu's code is fetched after the page loads, and only for signed-in visitors. Until then the picture alone shows. */
function Profile({ user }: { user: SessionUser }) {
  useEffect(() => identify(user.id), [user.id]);
  const [Menu, setMenu] = useState<typeof AccountMenuType | null>(null);
  useEffect(() => {
    let live = true;
    import("../AccountMenu").then((m) => live && setMenu(() => m.AccountMenu));
    return () => {
      live = false;
    };
  }, []);
  if (!Menu)
    return (
      <span className="grid size-11 place-items-center">
        <Avatar name={user.name} email={user.email} image={user.image} size={32} />
      </span>
    );
  return <Menu user={user} variant="header" />;
}
