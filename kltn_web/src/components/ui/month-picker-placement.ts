type HorizontalBounds = { left: number; right: number };

export function getMonthPickerPlacement(
  anchor: HorizontalBounds,
  bounds: HorizontalBounds,
  align: "left" | "right",
) {
  const minimumLeft = bounds.left + 8;
  const width = Math.min(264, Math.max(1, bounds.right - bounds.left - 16));
  const maximumLeft = Math.max(minimumLeft, bounds.right - 8 - width);
  const preferredLeft = align === "right" ? anchor.right - width : anchor.left;
  const left = Math.max(minimumLeft, Math.min(preferredLeft, maximumLeft));
  return { left: left - anchor.left, width };
}
