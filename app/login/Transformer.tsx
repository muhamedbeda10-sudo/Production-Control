// The sign-in panel's picture: a three-phase power transformer — the plant's
// own product — drawn with a window into its tank. Current runs in on the HV
// lines and out on the LV ones, the flux turns in the core and the three
// coils light one after another, a third of a cycle apart. Decoration only:
// the panel around it is aria-hidden, and all of it stands still for anyone
// who asked for less motion (globals.css, `.xf`).

const HV = [124, 150, 176];
const LV = [212, 230, 248];
const LIMBS = [134, 180, 226];

export function Transformer() {
  return (
    <svg className="xf" viewBox="0 -4 360 256" preserveAspectRatio="xMinYMid meet" focusable="false">
      <defs>
        <linearGradient id="xf-tank" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--xf-tank-top)" }} />
          <stop offset="1" style={{ stopColor: "var(--xf-tank-bottom)" }} />
        </linearGradient>
        <linearGradient id="xf-porcelain" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--xf-porcelain-edge)" }} />
          <stop offset="0.45" style={{ stopColor: "var(--xf-porcelain-light)" }} />
          <stop offset="1" style={{ stopColor: "var(--xf-porcelain-dark)" }} />
        </linearGradient>
        <linearGradient id="xf-copper" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--xf-copper-edge)" }} />
          <stop offset="0.5" style={{ stopColor: "var(--xf-copper-light)" }} />
          <stop offset="1" style={{ stopColor: "var(--xf-copper-edge)" }} />
        </linearGradient>
        <pattern id="xf-wind" width="4" height="3" patternUnits="userSpaceOnUse">
          <rect y="2.2" width="4" height="0.8" opacity="0.35" style={{ fill: "var(--xf-shadow)" }} />
        </pattern>
        <filter id="xf-blur" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      {/* the ground under it */}
      <ellipse cx="180" cy="244" rx="128" ry="6" opacity="0.35" style={{ fill: "var(--xf-shadow)" }} />

      {/* the supply: three HV lines in from above, three LV lines out to the right */}
      <g className="xf-line">
        {HV.map((x) => <path key={x} d={`M${x} -6 V31`} />)}
        {LV.map((x, i) => <path key={x} d={`M${x} 72 C${x} ${50 + i * 6} 300 ${44 + i * 10} 368 ${44 + i * 10}`} />)}
      </g>
      <g className="xf-flow">
        {HV.map((x) => <path key={x} d={`M${x} -6 V31`} />)}
        {LV.map((x, i) => <path key={x} d={`M${x} 72 C${x} ${50 + i * 6} 300 ${44 + i * 10} 368 ${44 + i * 10}`} />)}
      </g>

      <g className="xf-body">
        {/* radiators, both sides */}
        {[72, 262].map((x0) => (
          <g key={x0}>
            <rect x={x0} y="122" width="26" height="4" rx="2" style={{ fill: "var(--xf-yoke)" }} />
            <rect x={x0} y="214" width="26" height="4" rx="2" style={{ fill: "var(--xf-yoke)" }} />
            {[0, 5, 10, 15, 20].map((d) => (
              <rect key={d} x={x0 + 2 + d} y="118" width="3" height="104" rx="1.5" strokeWidth="0.6" style={{ fill: "var(--xf-core)", stroke: "var(--xf-rim)" }} />
            ))}
          </g>
        ))}

        {/* skid and tank */}
        <rect x="92" y="232" width="176" height="8" rx="2" style={{ fill: "var(--xf-base)" }} />
        <rect x="100" y="110" width="160" height="124" rx="6" fill="url(#xf-tank)" style={{ stroke: "var(--xf-rim)" }} />
        <rect x="96" y="106" width="168" height="7" rx="2" style={{ fill: "var(--xf-lid)" }} />

        {/* the window into the tank: core, coils and the flux */}
        <rect x="116" y="126" width="128" height="92" rx="4" style={{ fill: "var(--xf-window)", stroke: "var(--xf-window-rim)" }} />
        <g style={{ fill: "var(--xf-fin)" }}>
          <rect x="122" y="132" width="116" height="8" />
          <rect x="122" y="204" width="116" height="8" />
          {LIMBS.map((x) => <rect key={x} x={x - 4} y="132" width="8" height="80" />)}
        </g>
        {LIMBS.map((x, i) => (
          <g key={x}>
            <rect x={x - 13} y="146" width="26" height="52" rx="3" fill="url(#xf-copper)" />
            <rect x={x - 13} y="146" width="26" height="52" rx="3" fill="url(#xf-wind)" />
            <rect className={`xf-coil xf-ph${i}`} x={x - 13} y="146" width="26" height="52" rx="3" />
          </g>
        ))}
        <g className="xf-flux">
          <path d="M134 136 H180 V208 H134 Z" />
          <path className="xf-flux-rev" d="M226 136 H180 V208 H226 Z" />
        </g>

        {/* HV bushings: tall, many sheds */}
        {HV.map((x) => (
          <g key={x}>
            <rect x={x - 8} y="100" width="16" height="7" rx="1.5" style={{ fill: "var(--xf-bushing)" }} />
            <rect x={x - 3.5} y="44" width="7" height="58" fill="url(#xf-porcelain)" />
            {[0, 1, 2, 3, 4, 5, 6].map((k) => (
              <rect key={k} x={x - 8} y={50 + k * 7.5} width="16" height="3.5" rx="1.75" fill="url(#xf-porcelain)" />
            ))}
            <rect x={x - 2.5} y="36" width="5" height="9" style={{ fill: "var(--xf-terminal)" }} />
            <circle className="xf-spark" cx={x} cy="34" r="7" filter="url(#xf-blur)" />
            <circle cx={x} cy="34" r="3" style={{ fill: "var(--xf-terminal-cap)" }} />
          </g>
        ))}

        {/* LV bushings: short */}
        {LV.map((x) => (
          <g key={x}>
            <rect x={x - 6} y="100" width="12" height="7" rx="1.5" style={{ fill: "var(--xf-bushing)" }} />
            <rect x={x - 3} y="80" width="6" height="22" fill="url(#xf-porcelain)" />
            {[0, 1, 2].map((k) => (
              <rect key={k} x={x - 6} y={84 + k * 6} width="12" height="3" rx="1.5" fill="url(#xf-porcelain)" />
            ))}
            <rect x={x - 2} y="74" width="4" height="7" style={{ fill: "var(--xf-terminal)" }} />
            <circle className="xf-spark xf-spark-lv" cx={x} cy="73" r="6" filter="url(#xf-blur)" />
            <circle cx={x} cy="73" r="2.5" style={{ fill: "var(--xf-terminal-cap)" }} />
          </g>
        ))}

        {/* the rating plate */}
        <rect x="228" y="222" width="24" height="7" rx="1" style={{ fill: "var(--xf-lid)" }} />
        <rect x="231" y="224.5" width="18" height="2" rx="1" opacity="0.7" style={{ fill: "var(--xf-lamp)" }} />
      </g>
    </svg>
  );
}
