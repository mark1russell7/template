/** This function gives the relative luminance of WCAG 2 for an sRGB color with the channels 0 to 255. */
export function luminance([red, green, blue]: readonly [number, number, number]): number {
  const linear = (channel: number): number => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** This function gives the contrast of WCAG 2 between two opaque colors: 1 for equal colors, and 21 for black on white. */
export function contrastRatio(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** This function gives the contrast of two colors of the form `#rrggbb`. */
export function hexContrast(a: string, b: string): number {
  const channels = (hex: string): [number, number, number] => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
  return contrastRatio(channels(a), channels(b));
}
