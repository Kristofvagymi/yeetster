/** Curated two-stop gradients that keep white text legible. */
export const GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ["#f43f5e", "#f97316"], // rose -> orange
  ["#8b5cf6", "#ec4899"], // violet -> pink
  ["#0ea5e9", "#6366f1"], // sky -> indigo
  ["#10b981", "#0ea5e9"], // emerald -> sky
  ["#f59e0b", "#ef4444"], // amber -> red
  ["#14b8a6", "#22c55e"], // teal -> green
  ["#a855f7", "#3b82f6"], // purple -> blue
  ["#fb7185", "#c084fc"], // light rose -> light purple
  ["#22d3ee", "#a3e635"], // cyan -> lime
  ["#f472b6", "#fb923c"], // pink -> orange
  ["#4f46e5", "#06b6d4"], // indigo -> cyan
  ["#e11d48", "#7c3aed"], // crimson -> violet
];

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic gradient per track, so a song looks the same in every game. */
export function gradientFor(trackId: string): string {
  const [a, b] = GRADIENTS[hash(trackId) % GRADIENTS.length];
  const angle = 115 + (hash(trackId + "angle") % 50);
  return `linear-gradient(${angle}deg, ${a} 0%, ${b} 100%)`;
}
