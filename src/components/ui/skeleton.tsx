import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Placeholder block shown while data loads. Pulse is disabled under prefers-reduced-motion (see globals.css). */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-surface", className)} {...props} />;
}
