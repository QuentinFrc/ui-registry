import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Trimmed-down shadcn card: the registry demos only need these parts.
interface CardProps extends ComponentProps<"div"> {
  size?: "default" | "sm";
}

function Card({ className, size = "default", ...props }: CardProps) {
  return (
    <div
      className={cn(
        "group/card flex flex-col gap-4 overflow-hidden rounded-xl bg-background py-4 text-foreground text-sm ring-1 ring-foreground/10 has-data-[slot=card-footer]:pb-0 data-[size=sm]:gap-3 data-[size=sm]:py-3 data-[size=sm]:has-data-[slot=card-footer]:pb-0",
        className
      )}
      data-size={size}
      data-slot="card"
      {...props}
    />
  );
}

function CardContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("px-4 group-data-[size=sm]/card:px-3", className)}
      data-slot="card-content"
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex items-center border-t bg-muted/50 p-4 group-data-[size=sm]/card:p-3",
        className
      )}
      data-slot="card-footer"
      {...props}
    />
  );
}

export { Card, CardContent, CardFooter };
