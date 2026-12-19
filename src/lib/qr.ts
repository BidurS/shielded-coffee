import qrcode from 'qrcode-generator';

/**
 * A QR code as one SVG path from the module matrix: what components/Qr.tsx draws, and what the
 * builder's "Download QR" saves. No HTML injected, no canvas, no request.
 */
export function qrPath(text: string): { d: string; n: number } {
  // Q recovers a quarter of the code, far more than the small mark drawn over its centre.
  const q = qrcode(0, 'Q');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return { d, n };
}

/** A standalone SVG file of the code, dark on white with a quiet zone, for downloading. */
export function qrSvgFile(text: string): string {
  const { d, n } = qrPath(text);
  const m = 4;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${n + 2 * m} ${n + 2 * m}" width="${(n + 2 * m) * 8}" height="${(n + 2 * m) * 8}" shape-rendering="crispEdges"><rect x="${-m}" y="${-m}" width="${n + 2 * m}" height="${n + 2 * m}" fill="#ffffff"/><path d="${d}" fill="#0e1116"/></svg>\n`;
}
