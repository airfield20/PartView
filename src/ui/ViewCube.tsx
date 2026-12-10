/**
 * View cube (spec V-2): a small CSS 3D cube that turns with the camera. Clicking a face shows that
 * standard view; clicking a sphere on a corner shows that corner view (user request, replaces the Iso
 * button). Built from DOM buttons, so it needs no second WebGL context and works with the keyboard
 * and screen readers.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { StandardView, Viewer } from '../viewer/viewer';

const SIZE = 64; // px, edge length

/** Each face as (right, down, out) unit vectors in world space (Z up). See matrix notes below. */
const FACES: { view: StandardView; label: string; right: number[]; down: number[]; out: number[] }[] = [
  { view: 'front', label: 'Front', right: [1, 0, 0], down: [0, 0, -1], out: [0, -1, 0] },
  { view: 'back', label: 'Back', right: [-1, 0, 0], down: [0, 0, -1], out: [0, 1, 0] },
  { view: 'right', label: 'Right', right: [0, 1, 0], down: [0, 0, -1], out: [1, 0, 0] },
  { view: 'left', label: 'Left', right: [0, -1, 0], down: [0, 0, -1], out: [-1, 0, 0] },
  { view: 'top', label: 'Top', right: [1, 0, 0], down: [0, -1, 0], out: [0, 0, 1] },
  { view: 'bottom', label: 'Bottom', right: [1, 0, 0], down: [0, 1, 0], out: [0, 0, -1] },
];

/** The 8 corners: signs of (x, y, z). Front is −Y, so y = −1 is "front". */
const CORNERS: { s: [number, number, number]; name: string }[] = [];
for (const z of [1, -1])
  for (const y of [-1, 1])
    for (const x of [1, -1]) CORNERS.push({ s: [x, y, z], name: `${z > 0 ? 'top' : 'bottom'}-${y < 0 ? 'front' : 'back'}-${x > 0 ? 'right' : 'left'}` });

/** CSS matrix3d (column-major) placing a face: columns are its right, down and out axes, pushed out by half the cube. */
function faceMatrix(f: (typeof FACES)[number]): string {
  const h = SIZE / 2;
  const m = [...f.right, 0, ...f.down, 0, ...f.out, 0, f.out[0] * h, f.out[1] * h, f.out[2] * h, 1];
  return `matrix3d(${m.join(',')})`;
}

export function ViewCube({ viewer }: { viewer: Viewer | null }) {
  const cube = useRef<HTMLDivElement>(null);
  const dots = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (!viewer || !cube.current) return;
    const el = cube.current;
    const sync = () => {
      // World → CSS: the camera's view rotation, with Y flipped (CSS y points down).
      // That flip is a reflection, which is why each face's (right, down, out) frame is left-handed in world space.
      const e = viewer.camera.matrixWorldInverse.elements;
      el.style.transform = `matrix3d(${e[0]},${-e[1]},${e[2]},0,${e[4]},${-e[5]},${e[6]},0,${e[8]},${-e[9]},${e[10]},0,0,0,0,1)`;
      // Corner spheres sit flat on screen over their projected corners; the hidden (far) corner is left out.
      const h = SIZE / 2;
      CORNERS.forEach((c, i) => {
        const b = dots.current[i];
        if (!b) return;
        const [x, y, z] = c.s.map((v) => v * h);
        const sx = e[0] * x + e[4] * y + e[8] * z;
        const sy = -(e[1] * x + e[5] * y + e[9] * z);
        const depth = (e[2] * c.s[0] + e[6] * c.s[1] + e[10] * c.s[2]) / Math.sqrt(3); // toward the camera > 0
        b.style.transform = `translate(${sx}px, ${sy}px)`;
        b.hidden = depth < -0.5;
        b.style.zIndex = depth > 0 ? '2' : '0';
      });
    };
    viewer.camera.updateMatrixWorld();
    sync();
    // matrixWorldInverse updates during render, so sync on the next frame after each change.
    return viewer.onCameraChange(() => requestAnimationFrame(sync));
  }, [viewer]);

  return (
    <div class="viewcube" role="group" aria-label="Standard views" data-testid="viewcube">
      <div class="viewcube-stage">
        <div class="viewcube-cube" ref={cube}>
          {FACES.map((f) => (
            <button
              type="button"
              key={f.view}
              class={`viewcube-face face-${f.view}`}
              style={{ transform: faceMatrix(f), width: `${SIZE}px`, height: `${SIZE}px` }}
              onClick={() => viewer?.setView(f.view, { animate: true })}
              aria-label={`${f.label} view`}
              title={`${f.label} view`}
              data-testid={`view-${f.view}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div class="viewcube-corners">
          {CORNERS.map((c, i) => (
            <button
              type="button"
              key={c.name}
              ref={(b) => {
                dots.current[i] = b;
              }}
              class="viewcube-corner"
              onClick={() => viewer?.setViewDir(c.s, { animate: true })}
              aria-label={`${c.name.replace(/-/g, ' ')} corner view`}
              title={`${c.name.replace(/-/g, ' ')} corner view`}
              data-testid={`view-corner-${c.name}`}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
