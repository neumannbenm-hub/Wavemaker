/** A work category label with its color dot (colors are brand-safe tones). */
const DOT: Record<string, string> = {
  slate: "bg-slate dark:bg-mist", blue: "bg-info", green: "bg-good", amber: "bg-warn", red: "bg-danger", violet: "bg-violet",
};
export const CATEGORY_COLORS = ["slate", "blue", "green", "amber", "red", "violet"] as const;

export function CategoryBadge({ name, color, className = "" }: { name: string; color: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-subtle px-2 py-0.5 text-xs font-semibold text-fg ring-1 ring-inset ring-line ${className}`} data-testid="category-badge">
      <span aria-hidden className={`size-2 rounded-full ${DOT[color] ?? DOT.slate}`} />
      {name}
    </span>
  );
}

export function CategoryDot({ color }: { color: string }) {
  return <span aria-hidden className={`inline-block size-2 shrink-0 rounded-full ${DOT[color] ?? DOT.slate}`} />;
}
