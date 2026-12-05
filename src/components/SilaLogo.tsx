interface SilaLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

export function SilaLogo({ size = 34, animated = true, className = '' }: SilaLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 overflow-hidden ${className}`.trim()}
    >
      <defs>
        <radialGradient id="silaOuterTeal" cx="42%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#074450" />
          <stop offset="100%" stopColor="#032830" />
        </radialGradient>
        <clipPath id="silaRingClip">
          <circle cx="50" cy="50" r="27.5" />
        </clipPath>
      </defs>

      {/* Outer deep teal emblem circle */}
      <circle cx="50" cy="50" r="46" fill="url(#silaOuterTeal)" />

      {/* Concentric inner ring */}
      <circle cx="50" cy="50" r="30" stroke="#688B90" strokeWidth="3.2" />

      {/* Moving amber-yellow core (glides smoothly left & right) */}
      <g clipPath="url(#silaRingClip)">
        <circle
          cx="50"
          cy="50"
          r="13.5"
          fill="#F3AC36"
          className={animated ? 'sila-logo-sway' : undefined}
        />
      </g>
    </svg>
  );
}
