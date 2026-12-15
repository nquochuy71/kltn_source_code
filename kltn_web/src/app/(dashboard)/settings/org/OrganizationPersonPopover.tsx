"use client";

import { UserAvatar } from "@/components/ui/UserAvatar";
import { cn } from "@/lib/utils";
import { UserProfilePopover } from "@/components/ui/UserProfilePopover";
import type { OrganizationPerson } from "@/modules/settings/org-actions";

export function OrganizationPersonPopover({ person, viewerUserId, large = false, align = "start" }: {
  person: OrganizationPerson;
  viewerUserId: string;
  large?: boolean;
  align?: "start" | "end";
}) {
  return (
    <UserProfilePopover
      assignee={person}
      viewerUserId={viewerUserId}
      className={cn("w-full min-w-0 rounded-md px-1 py-1.5 transition-colors hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-brand-950", align === "end" && "justify-end text-right")}
      trigger={
        <span className={cn("flex min-w-0 items-center gap-3", align === "end" && "justify-end")}>
          <UserAvatar name={person.name} avatarUrl={person.avatarUrl} imageSizes={large ? "40px" : "32px"} className={cn("border-brand-500/30 bg-brand-50 dark:text-brand-400", large ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs")} />
          <span className={cn("min-w-0 truncate text-sm font-medium", large ? "text-brand-700 dark:text-brand-400" : "text-zinc-700 dark:text-zinc-200")}>{person.name}</span>
        </span>
      }
    />
  );
}
