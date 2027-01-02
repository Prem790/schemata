/**
 * Room kept clear round the map. The controls have a row of their own under it, so they never cover a part. The map
 * opens whole when its labels stay legible, and otherwise at the smallest legible size.
 */
export const frame = { side: 16, top: 16, bottom: 16, phone: 14, minimum: 0.45, phoneMinimum: 0.82, maximum: 1.45 } as const;

/** Below this width a map box counts as a phone. */
export const PHONE_BOX = 600;

export function openingViewport(width: number, boxWidth: number, height = 1, boxHeight = Infinity, fit = false) {
  const phone = boxWidth < PHONE_BOX;
  const side = phone ? frame.phone : frame.side;
  const top = phone ? frame.phone : frame.top;
  const available = boxHeight - top - (phone ? frame.phone : frame.bottom);
  const zoom = Math.max(
    fit ? 0.05 : phone ? frame.phoneMinimum : frame.minimum,
    Math.min(frame.maximum, (boxWidth - 2 * side) / Math.max(1, width), available / Math.max(1, height)),
  );
  return {
    x: Math.round(Math.max(side, (boxWidth - width * zoom) / 2)),
    y: top + (Number.isFinite(available) ? Math.round(Math.max(0, (available - height * zoom) / 2)) : 0),
    zoom,
  };
}

type Box = { x: number; y: number; width: number; height: number };

/** The view that centres some boxes, no closer than reading size and leaving `right` pixels free at the right. */
export function viewportFor(boxes: Box[], boxWidth: number, boxHeight: number, right = 0) {
  const phone = boxWidth < PHONE_BOX;
  const [padX, padY] = phone ? [20, 28] : [56, 56];
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...boxes.map((b) => b.x + b.width)) - x0;
  const h = Math.max(...boxes.map((b) => b.y + b.height)) - y0;
  const [roomX, roomY] = [boxWidth - right, boxHeight];
  const zoom = Math.max(0.3, Math.min(1.15, (roomX - 2 * padX) / w, (roomY - 2 * padY) / h));
  return { x: roomX / 2 - (x0 + w / 2) * zoom, y: roomY / 2 - (y0 + h / 2) * zoom, zoom };
}
