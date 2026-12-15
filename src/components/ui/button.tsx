import * as React from "react";
import { cn } from "@/lib/utils";

type Variant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive";
type Size = "sm" | "md" | "lg" | "icon";

// Every variant has a pressed state as well as a hover one. Hover does not
// exist under a thumb, so without `active:` a tapped button looks untouched
// until whatever it started comes back. The neutral ones press a step deeper
// than they hover, so a mouse press reads as going in rather than letting go.
const variants: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-foreground shadow-sm shadow-primary/20 hover:bg-primary/90 active:bg-primary/80",
  secondary:
    "bg-card text-foreground border border-border shadow-sm hover:bg-muted active:bg-border/70",
  outline:
    "border border-border bg-transparent hover:bg-muted active:bg-border/70",
  ghost:
    "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-border/70 active:text-foreground",
  destructive:
    "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90 active:bg-destructive/80",
};

// `md` and `icon` are the shared control height (36px for a mouse, 44px under a
// thumb) so a button lines up with the field beside it. It is one height class,
// which a caller's own `h-8` still replaces cleanly.
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-sm gap-1.5 pointer-coarse:h-10",
  md: "h-(--control-h) px-4 text-sm gap-2",
  lg: "h-10 px-5 text-sm gap-2 pointer-coarse:h-11",
  icon: "h-(--control-h) w-(--control-h) shrink-0",
};

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors",
        // The offset takes the page colour: left at its default it is white,
        // a bright halo round every focused button in the dark theme.
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        "disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
