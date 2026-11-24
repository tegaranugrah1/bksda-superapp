import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Direct Page Header integrated directly on the open workspace (DESIGN.md). */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-[26px] font-semibold text-[var(--ds-fg)] tracking-tight leading-tight">
          {title}
        </h1>
        {description ? (
          <p className="text-[13px] sm:text-sm text-[var(--ds-fg-muted)] mt-1 leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      ) : null}
    </div>
  );
}
