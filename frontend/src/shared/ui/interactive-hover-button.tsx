// Adapted from Magic UI InteractiveHoverButton (MIT). See docs/third-party/magic-ui.md.
import { ArrowRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "./button";

export function InteractiveHoverButton({
  children,
  icon,
  className,
  disabled,
  ...props
}: Omit<ComponentProps<typeof Button>, "asChild"> & { icon: ReactNode }) {
  return (
    <Button {...props} className={cn("atlas-interactive-cta", className)} disabled={disabled}>
      <span className="atlas-interactive-cta__sweep" aria-hidden="true" />
      <span className="atlas-interactive-cta__icon" aria-hidden="true">
        {icon}
        {!disabled && <ArrowRight size={18} className="atlas-interactive-cta__arrow" />}
      </span>
      {children}
    </Button>
  );
}
