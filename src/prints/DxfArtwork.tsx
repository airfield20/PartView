import { sheetFrame, type DxfDrawing, type Shape } from './dxfSheet';

/** Shared vector artwork for the interactive print and its upload thumbnail. */
export function DxfArtwork({ drawing: d, width, height }: { drawing: DxfDrawing; width?: number; height?: number }) {
  const f = sheetFrame(d);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} class="dxf-svg" viewBox={`${f.x0} ${-f.y1} ${f.W} ${f.H}`} preserveAspectRatio="none" data-testid="dxf-svg" data-shapes={d.shapes.length}>
      <g transform="scale(1,-1)">{d.shapes.map(drawShape)}</g>
    </svg>
  );
}

function drawShape(s: Shape, i: number) {
  const dash = 'dash' in s && s.dash ? { 'stroke-dasharray': '6 4' } : {};
  const common = { stroke: s.color, fill: 'none', 'vector-effect': 'non-scaling-stroke', ...dash };
  switch (s.k) {
    case 'line':
      return <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} {...common} />;
    case 'circle':
      return <circle key={i} cx={s.c[0]} cy={s.c[1]} r={s.r} {...common} />;
    case 'arc': {
      const tau = Math.PI * 2;
      const span = ((((s.a1 - s.a0) % tau) + tau) % tau) || tau;
      const p0 = [s.c[0] + s.r * Math.cos(s.a0), s.c[1] + s.r * Math.sin(s.a0)];
      const p1 = [s.c[0] + s.r * Math.cos(s.a0 + span), s.c[1] + s.r * Math.sin(s.a0 + span)];
      // y is flipped by the group, so counter-clockwise in the drawing is sweep-flag 1 here.
      return <path key={i} d={`M${p0[0]} ${p0[1]}A${s.r} ${s.r} 0 ${span > Math.PI ? 1 : 0} 1 ${p1[0]} ${p1[1]}`} {...common} />;
    }
    case 'poly':
      return <polyline key={i} points={s.pts.map((p) => `${p[0]},${p[1]}`).join(' ') + (s.closed ? ` ${s.pts[0][0]},${s.pts[0][1]}` : '')} {...common} />;
    case 'point':
      return <circle key={i} cx={s.at[0]} cy={s.at[1]} r={0.4} fill={s.color} />;
    case 'text':
      return (
        <text key={i} transform={`translate(${s.at[0]} ${s.at[1]}) rotate(${(s.rot * 180) / Math.PI}) scale(1,-1)`} font-size={s.h} fill={s.color} text-anchor={s.anchor} font-family="Lexend, system-ui, sans-serif">
          {s.text}
        </text>
      );
  }
}
