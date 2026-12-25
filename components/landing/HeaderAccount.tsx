"use client";

import { identify } from "@/lib/analytics/client";
import { useEffect, useState } from "react";
import type { SessionUser } from "@/lib/session";
import type { AccountMenu as AccountMenuType } from "../AccountMenu";
import { Avatar } from "../Avatar";

/**
 * The signed-in visitor's avatar on the home page; it opens their account menu. The menu's code is fetched after the
 * page loads and only for signed-in visitors, so the home page stays light for everyone else. Until it arrives the
 * same avatar shows in its place.
 */
export function HeaderAccount({ user }: { user: SessionUser }) {
  useEffect(() => identify(user.id), [user.id]);
  const [Menu, setMenu] = useState<typeof AccountMenuType | null>(null);
  useEffect(() => {
    let live = true;
    import("../AccountMenu").then((m) => live && setMenu(() => m.AccountMenu));
    return () => {
      live = false;
    };
  }, []);
  if (!Menu) return <Avatar name={user.name} email={user.email} image={user.image} size={32} />;
  return <Menu user={user} variant="header" />;
}
