import { forwardRef } from "react";
import { cn } from "@/lib/utils";

const base =
  "w-full rounded-lg border px-3 py-2.5 text-sm bg-white text-steel-800 placeholder:text-steel-400 " +
  "border-steel-200 focus:border-instrument-500 focus:outline-none focus:ring-2 focus:ring-instrument-500/20 " +
  "dark:bg-steel-900 dark:text-steel-100 dark:border-steel-600 dark:placeholder:text-steel-500 disabled:opacity-60";

// Number fields select their whole value on focus, so tapping a "0" and typing
// replaces it instead of producing "05000".
const Input = forwardRef(({ className, error, onFocus, ...props }, ref) => (
  <div className="w-full">
    <input
      ref={ref}
      className={cn(base, error && "border-danger focus:border-danger focus:ring-danger/20", className)}
      onFocus={(e) => {
        if (props.type === "number") e.target.select();
        onFocus?.(e);
      }}
      {...props}
    />
    {error && <p className="mt-1 text-xs text-danger">{error}</p>}
  </div>
));
Input.displayName = "Input";

const Textarea = forwardRef(({ className, error, rows = 3, ...props }, ref) => (
  <div className="w-full">
    <textarea ref={ref} rows={rows} className={cn(base, "resize-y", error && "border-danger", className)} {...props} />
    {error && <p className="mt-1 text-xs text-danger">{error}</p>}
  </div>
));
Textarea.displayName = "Textarea";

function Label({ className, ...props }) {
  return <label className={cn("mb-1.5 block text-xs font-semibold uppercase tracking-wide text-steel-500 dark:text-steel-400", className)} {...props} />;
}

export { Input, Label, Textarea };
