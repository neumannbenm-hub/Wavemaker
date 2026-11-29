/** Room tile colors by housekeeping status (brand tokens). */
export const STATUS_TILE: Record<string, string> = {
  dirty: "border-danger/40 bg-danger-soft",
  in_progress: "border-violet/40 bg-violet-soft",
  clean: "border-info/40 bg-info-soft",
  inspected: "border-good/40 bg-good-soft",
  out_of_order: "border-fg/30 bg-subtle opacity-80",
  out_of_service: "border-fg/30 bg-subtle opacity-80",
};
export const STATUS_TEXT: Record<string, string> = {
  dirty: "text-danger", in_progress: "text-violet", clean: "text-info", inspected: "text-good", out_of_order: "text-fg", out_of_service: "text-fg",
};
