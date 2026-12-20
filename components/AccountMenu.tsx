"use client";

import { ChevronsUpDown, Gauge, LogOut, MessageSquare, Monitor, Moon, Settings, Sun } from "lucide-react";
import { useState } from "react";
import type { SessionUser } from "@/lib/session";
import { resetAnalytics } from "@/lib/analytics/client";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme";
import { Avatar } from "./Avatar";
import { useTheme } from "./theme";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

type Usage = { limit: number; remaining: number } | null;

const THEME_LABEL: Record<ThemePreference, { label: string; Icon: typeof Sun }> = {
  light: { label: "Light", Icon: Sun },
  dark: { label: "Dark", Icon: Moon },
  system: { label: "System", Icon: Monitor },
};

/**
 * The signed-in person's menu: who they are, their chats, designs left today, theme, settings and sign out.
 * `variant`: "header" is the avatar button on the home page; "sidebar" is the full-width row at the foot of the app's
 * sidebar. `onSignOut` runs before leaving; signing out always lands on the home page.
 */
export function AccountMenu({
  user,
  variant,
  onSignOut,
  showChatsLink = true,
}: {
  user: SessionUser;
  variant: "header" | "sidebar";
  onSignOut?: () => void;
  showChatsLink?: boolean;
}) {
  const { preference, setPreference } = useTheme();
  const [usage, setUsage] = useState<Usage>(null);
  const display = user.name || user.email.split("@")[0];

  // Designs left today, fetched each time the menu opens so it's always current.
  const loadUsage = () => {
    fetch("/api/usage")
      .then((r) => (r.ok ? r.json() : null))
      .then((u) => u && setUsage({ limit: u.limit, remaining: u.remaining }))
      .catch(() => {});
  };

  const signOut = async () => {
    onSignOut?.();
    // Loaded on click, so the sign-in library isn't part of the home page's first download.
    const { authClient } = await import("@/lib/auth/client");
    await authClient.signOut().catch(() => {});
    resetAnalytics();
    window.location.assign("/");
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && loadUsage()}>
      <DropdownMenuTrigger
        className={
          variant === "header"
            ? "rounded-full outline-offset-2 transition-opacity hover:opacity-90"
            : "flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent"
        }
        aria-label={`Account menu for ${display}`}
      >
        <Avatar name={user.name} email={user.email} image={user.image} size={variant === "header" ? 32 : 30} />
        {variant === "sidebar" && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{display}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{user.email}</span>
            </span>
            <ChevronsUpDown size={14} className="shrink-0 text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent align={variant === "header" ? "end" : "start"} side={variant === "header" ? "bottom" : "top"} className="w-64">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
          <Avatar name={user.name} email={user.email} image={user.image} size={36} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{display}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {showChatsLink && (
          <DropdownMenuItem asChild>
            <a href="/chat">
              <MessageSquare /> Go to chats
            </a>
          </DropdownMenuItem>
        )}
        <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
          <Gauge className="size-4 shrink-0" />
          {usage
            ? usage.limit > 0
              ? `${usage.remaining} of ${usage.limit} designs left today`
              : "No daily design limit"
            : "Checking designs left today…"}
        </div>
        <DropdownMenuSeparator />

        <DropdownMenuLabel className="pb-1 text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={preference} onValueChange={(v) => setPreference(v as ThemePreference)}>
          {THEME_PREFERENCES.map((p) => {
            const { label, Icon } = THEME_LABEL[p];
            return (
              <DropdownMenuRadioItem key={p} value={p} onSelect={(e) => e.preventDefault()}>
                <Icon /> {label}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <a href="/settings">
            <Settings /> Settings
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={signOut}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
