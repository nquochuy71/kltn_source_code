"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

type UserAvatarProps = {
  name: string;
  avatarUrl?: string | null;
  className?: string;
  imageSizes?: string;
  title?: string;
};

export function UserAvatar({
  name,
  avatarUrl,
  className,
  imageSizes = "48px",
  title,
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(avatarUrl && failedUrl !== avatarUrl);

  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-brand-300 font-bold text-brand-700 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-300",
        className,
      )}
      aria-label={`Ảnh đại diện của ${name}`}
      title={title ?? name}
    >
      {showImage ? (
        <Image
          src={avatarUrl!}
          alt={`Ảnh đại diện của ${name}`}
          fill
          sizes={imageSizes}
          unoptimized
          className="object-cover"
          onError={() => setFailedUrl(avatarUrl!)}
        />
      ) : (
        <span aria-hidden="true">{getInitials(name)}</span>
      )}
    </span>
  );
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "NV";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
