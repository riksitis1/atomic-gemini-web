interface GeminiSparkleProps {
  size?: number;
  spinning?: boolean;
}

export function GeminiSparkle({ size = 24, spinning = false }: GeminiSparkleProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#9aa0a6"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? 'sparkle-spin' : undefined}
      aria-hidden="true"
    >
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <line x1="8" y1="8.5" x2="16" y2="8.5" />
      <line x1="8" y1="12.5" x2="16" y2="12.5" />
      <line x1="8" y1="16.5" x2="12.5" y2="16.5" />
    </svg>
  );
}
