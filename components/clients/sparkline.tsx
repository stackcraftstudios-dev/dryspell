export function ScoreSparkline({
  points,
}: {
  points: Array<{ score: number; computed_at: string }>;
}) {
  if (points.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
        No 90-day history recorded yet.
      </div>
    );
  }

  const ordered = [...points].sort(
    (a, b) => new Date(a.computed_at).getTime() - new Date(b.computed_at).getTime()
  );

  const width = 460;
  const height = 110;
  const pad = 12;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const coords = ordered.map((p, i) => {
    const x = ordered.length === 1 ? width / 2 : pad + (i / (ordered.length - 1)) * innerW;
    const clamped = Math.max(0, Math.min(100, p.score));
    const y = pad + ((100 - clamped) / 100) * innerH;
    return { x, y, score: clamped };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const yGreen = pad + ((100 - 75) / 100) * innerH;
  const yYellow = pad + ((100 - 50) / 100) * innerH;

  return (
    <div className="w-full overflow-hidden rounded-md border border-border bg-card p-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-28 w-full"
        role="img"
        aria-label="90-day client health score trend"
      >
        <line
          x1={pad}
          y1={yGreen}
          x2={width - pad}
          y2={yGreen}
          stroke="#a7f3d0"
          strokeDasharray="4 4"
        />
        <line
          x1={pad}
          y1={yYellow}
          x2={width - pad}
          y2={yYellow}
          stroke="#fde68a"
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke="#1c1917"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polyline}
        />
        {coords.map((c, idx) => (
          <circle key={idx} cx={c.x} cy={c.y} r="3" fill="#1c1917" />
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{new Date(ordered[0]?.computed_at ?? "").toLocaleDateString()}</span>
        <span>Dashed lines: 75 (Green) and 50 (Yellow)</span>
        <span>{new Date(ordered[ordered.length - 1]?.computed_at ?? "").toLocaleDateString()}</span>
      </div>
    </div>
  );
}
