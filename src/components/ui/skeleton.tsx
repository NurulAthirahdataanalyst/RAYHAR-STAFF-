import * as React from "react";
import { cn } from "@/lib/utils";

const SKELETON_SHIMMER_DURATION_MS = 1400;

function Skeleton({ className, style, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  // Phase-lock all mounted skeletons to a shared animation clock so shimmers sweep in unison.
  const syncDelay = React.useMemo(() => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    return `-${Math.round(now % SKELETON_SHIMMER_DURATION_MS)}ms`;
  }, []);

  return (
    <div
      className={cn(
        "skeleton-shimmer rounded-md bg-slate-200/80 dark:bg-slate-800/70",
        className
      )}
      style={{
        ...({ "--skeleton-delay": syncDelay } as React.CSSProperties),
        ...style,
      }}
      {...props}
    />
  );
}

export { Skeleton };
