export type Rgb = [number, number, number];

export const toHex = (rgb: Rgb) => `#${rgb.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

export function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map(index => a[index] + (b[index] - a[index]) * t) as Rgb;
