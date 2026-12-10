import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import initOpenCascade from 'replicad-opencascadejs';
import { assignColours, readStepColours } from '../../src/importers/stepColors';
import { extractStep } from '../../src/importers/occtExtract';
import type { FaceInfo } from '../../src/geometry/brep';

/* eslint-disable @typescript-eslint/no-explicit-any */
const dir = new URL('../../test-files/', import.meta.url);
const read = (n: string) => readFileSync(new URL(n, dir));
// OpenCascade reports linear RGB; STEP stores display (sRGB) values.
const toSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

const step = (body: string) => `ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n${body}\nENDSEC;\nEND-ISO-10303-21;`;
const face = (id: number, surf: number) => `#${id}=ADVANCED_FACE('',(),#${surf},.T.);`;

describe('STEP colour reader', () => {
  it('reports no colours for a file without any', () => {
    expect(readStepColours(read('cube_hole_AP214IS.step').toString('latin1')).any).toBe(false);
  });

  it('gives faces their own colour, else the body colour, and prefers front-side styles', () => {
    const text = step(
      [
        '#1=PLANE(\'\',#99);',
        '#2=CYLINDRICAL_SURFACE(\'\',#99,5.);',
        face(10, 1),
        face(11, 2),
        face(12, 1),
        "#20=CLOSED_SHELL('',(#10,#11,#12));",
        "#21=MANIFOLD_SOLID_BREP('',#20);",
        "#30=COLOUR_RGB('',0.2,0.4,0.6);",
        "#31=FILL_AREA_STYLE_COLOUR('',#30);#32=FILL_AREA_STYLE('',(#31));#33=SURFACE_STYLE_FILL_AREA(#32);#34=SURFACE_SIDE_STYLE('',(#33));",
        '#35=SURFACE_STYLE_USAGE(.BOTH.,#34);#36=PRESENTATION_STYLE_ASSIGNMENT((#35));',
        "#37=STYLED_ITEM('',(#36),#21);",
        // Face 11: back side green, front side named red: front wins.
        "#40=DRAUGHTING_PRE_DEFINED_COLOUR('red');#41=FILL_AREA_STYLE_COLOUR('',#40);#42=FILL_AREA_STYLE('',(#41));#43=SURFACE_STYLE_FILL_AREA(#42);#44=SURFACE_SIDE_STYLE('',(#43));#45=SURFACE_STYLE_USAGE(.POSITIVE.,#44);",
        "#50=COLOUR_RGB('',0.,1.,0.);#51=FILL_AREA_STYLE_COLOUR('',#50);#52=FILL_AREA_STYLE('',(#51));#53=SURFACE_STYLE_FILL_AREA(#52);#54=SURFACE_SIDE_STYLE('',(#53));#55=SURFACE_STYLE_USAGE(.NEGATIVE.,#54);",
        '#56=PRESENTATION_STYLE_ASSIGNMENT((#55,#45));',
        "#57=OVER_RIDING_STYLED_ITEM('',(#56),#11,#37);",
        // Curve styles are not surface colours.
        "#60=COLOUR_RGB('',1.,1.,1.);#61=CURVE_STYLE('',#99,#99,#60);#62=PRESENTATION_STYLE_ASSIGNMENT((#61));#63=STYLED_ITEM('',(#62),#12);",
      ].join('\n'),
    );
    const info = readStepColours(text);
    expect(info.any).toBe(true);
    expect(info.faces).toEqual([
      { type: 'plane', colour: [0.2, 0.4, 0.6] },
      { type: 'cylinder', colour: [1, 0, 0] },
      { type: 'plane', colour: [0.2, 0.4, 0.6] },
    ]);
  });

  it('applies colours by face order only when the surface types line up; one colour applies anywhere', () => {
    const faces = (types: string[]) => types.map((t, id) => ({ id, surface: { type: t }, area: 1, reversed: false, edges: [] }) as unknown as FaceInfo);
    const info = { any: true, faces: [{ type: 'plane' as const, colour: [1, 0, 0] as [number, number, number] }, { type: 'cylinder' as const, colour: [0, 1, 0] as [number, number, number] }] };
    expect(assignColours(faces(['plane', 'cylinder']), info).method).toBe('order');
    expect(assignColours(faces(['cylinder', 'plane']), info).method).toBe('none');
    const one = { any: true, faces: [{ type: 'plane' as const, colour: [1, 0, 0] as [number, number, number] }] };
    const r = assignColours(faces(['cylinder', 'plane', 'plane']), one);
    expect(r.method).toBe('single');
    expect(Array.from(r.colours)).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  });

  it.each(['colored_block_AP214.step', 'two_bodies_AP242.step'])('%s: every face matches OpenCascade\'s colour reader', async (name) => {
    const oc = await (initOpenCascade as unknown as () => Promise<any>)();
    const m = extractStep(oc, new Uint8Array(read(name)));
    const { colours, method } = assignColours(m.brep.faces, readStepColours(read(name).toString('latin1')));
    expect(method).toBe('order');
    const truth: number[][] = JSON.parse(readFileSync(new URL(`expected/${name.replace('.step', '.colors.json')}`, dir), 'utf8')).faces;
    truth.forEach((c, i) => c.map(toSrgb).forEach((v, k) => expect(colours[i * 3 + k]).toBeCloseTo(v, 3)));
  }, 60_000);
});
