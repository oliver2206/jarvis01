interface JarvisOrbProps {
  state: 'idle' | 'thinking' | 'speaking';
  size?: 'sm' | 'lg';
}

export function JarvisOrb({ state, size = 'lg' }: JarvisOrbProps) {
  const isLarge = size === 'lg';
  const dim = isLarge ? 128 : 32;
  const strokeMain = state === 'speaking' ? '#38BDF8' : state === 'thinking' ? '#F59E0B' : '#38BDF8';

  return (
    <div
      className="relative inline-flex items-center justify-center select-none"
      style={{ width: dim, height: dim }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 120 120"
        className="w-full h-full overflow-visible"
        fill="none"
      >
        {/* Subtle outer geometric scale ring */}
        <circle
          cx="60"
          cy="60"
          r="54"
          stroke="rgba(148, 163, 184, 0.16)"
          strokeWidth="1"
        />

        {/* Rotating segmented outer arc */}
        <g
          className={state === 'idle' ? 'animate-orbit-slow' : 'animate-orbit-slow'}
          style={{
            transformOrigin: '60px 60px',
            animationDuration: state === 'thinking' ? '4s' : state === 'speaking' ? '8s' : '24s',
          }}
        >
          <circle
            cx="60"
            cy="60"
            r="46"
            stroke={strokeMain}
            strokeOpacity={state === 'idle' ? 0.35 : 0.75}
            strokeWidth="1.5"
            strokeDasharray="24 14 8 14"
            strokeLinecap="round"
          />
        </g>

        {/* Counter-rotating inner precision ring */}
        <g
          className="animate-orbit-reverse"
          style={{
            transformOrigin: '60px 60px',
            animationDuration: state === 'thinking' ? '3s' : state === 'speaking' ? '6s' : '16s',
          }}
        >
          <circle
            cx="60"
            cy="60"
            r="34"
            stroke="rgba(226, 232, 240, 0.25)"
            strokeWidth="1"
            strokeDasharray="4 8"
          />
          <circle
            cx="60"
            cy="60"
            r="26"
            stroke={strokeMain}
            strokeOpacity={state === 'idle' ? 0.5 : 0.9}
            strokeWidth="1.5"
            strokeDasharray="42 20"
            strokeLinecap="round"
          />
        </g>

        {/* Core aperture */}
        <circle
          cx="60"
          cy="60"
          r={state === 'speaking' ? 14 : state === 'thinking' ? 12 : 10}
          fill={strokeMain}
          fillOpacity={state === 'idle' ? 0.14 : 0.24}
          stroke={strokeMain}
          strokeWidth="1.5"
          className="transition-all duration-200"
        />
        <circle
          cx="60"
          cy="60"
          r="3.5"
          fill={strokeMain}
        />
      </svg>
    </div>
  );
}
