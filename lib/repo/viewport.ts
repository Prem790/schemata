/** Keep toolbar and legend clear. At phone widths preserve type size and pan instead. */
export const frame = { side: 16, mobileTop: 100, top: 56, bottom: 52, minimum: 0.82, maximum: 1.45 } as const;

export function openingViewport(width: number, boxWidth: number, height = 1, boxHeight = Infinity, fit = false) {
  const top = boxWidth < 600 ? frame.mobileTop : frame.top;
  const available = boxHeight - top - frame.bottom;
  const zoom = Math.max(
    fit ? 0.05 : frame.minimum,
    Math.min(frame.maximum, (boxWidth - 2 * frame.side) / Math.max(1, width), available / Math.max(1, height)),
  );
  return {
    x: Math.round(Math.max(frame.side, (boxWidth - width * zoom) / 2)),
    y: top + (Number.isFinite(available) ? Math.round(Math.max(0, (available - height * zoom) / 2)) : 0),
    zoom,
  };
}
