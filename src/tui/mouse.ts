export type WheelDirection = "up" | "down";

/**
 * Parses SGR mouse reports (ESC [ < button ; x ; y M/m ) and returns wheel
 * directions. Button 64 is wheel up, 65 is wheel down.
 */
export function parseWheelEvents(data: string): WheelDirection[] {
  const directions: WheelDirection[] = [];
  const pattern = /\x1b\[<(\d+);\d+;\d+[Mm]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(data))) {
    const button = Number.parseInt(match[1] ?? "", 10);
    if (!Number.isFinite(button)) continue;
    if ((button & 64) === 64) directions.push((button & 1) === 1 ? "down" : "up");
  }
  return directions;
}
