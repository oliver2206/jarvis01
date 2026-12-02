interface JarvisCursorOverlayProps {
  visible: boolean;
  x: number;
  y: number;
  clicking: boolean;
  label?: string;
}

export function JarvisCursorOverlay({
  visible,
  x,
  y,
  clicking,
  label,
}: JarvisCursorOverlayProps) {
  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[90] pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    >
      <div
        className="absolute transition-[left,top] duration-300 ease-out"
        style={{ left: `${x}px`, top: `${y}px` }}
      >
        {/* Click ripple ring */}
        {clicking && (
          <span className="absolute -left-4 -top-4 w-8 h-8 rounded-full border-2 border-sky-400 bg-sky-400/20 animate-ping" />
        )}

        {/* Crisp pointer SVG */}
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          className={`drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)] transition-transform duration-150 ${
            clicking ? 'scale-90' : 'scale-100'
          }`}
        >
          <path
            d="M4 3L19 11.5L11.5 13.5L9 20.5L4 3Z"
            fill="#38BDF8"
            stroke="#090D16"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>

        {/* Subtle coordinate & action readout */}
        <div className="ml-5 -mt-1 px-2 py-0.5 rounded border border-sky-500/40 bg-[#090D16]/95 text-[10px] font-mono text-sky-200 whitespace-nowrap shadow-md">
          {label ? `${label} · ` : ''}({x}, {y})
        </div>
      </div>
    </div>
  );
}
