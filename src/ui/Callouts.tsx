/**
 * M8 callout UI (spec: Callouts C-1 … C-5, C-7, C-8; Saved views V-7; user requests 2026-12-10):
 *   - CalloutEditor: note, tolerance, severity, the callout's view; opens for new callouts.
 *   - AuthorPanel: slide-in from the left in Author mode: notepad, callout list, saved views.
 *   - CalloutStrip: Machinist View's side-scrolling cards along the bottom, with Show all / Hide all.
 *   - NotepadBox and ViewsMenu: Machinist View, under the camera controls.
 * Machinists can add and edit callouts too (through the cards), but the cards are for reading.
 */
import { setZero } from '../zero/moveZero';
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, useStore } from '../store/store';
import { NOTEPAD_MAX, shownCallouts, type Units } from '../store/state';
import { isPinnable, isPrintType } from '../prints/printImporter';
import { NAME_MAX, NOTE_MAX, calloutTitle, isOn3d, toleranceText, type Callout, type Severity, type Tolerance } from '../callouts/model';
import { setAllCallouts, showCallout, startPinning } from '../callouts/actions';
import { currentGeometry } from '../tools/current';
import { boxCorners } from '../measure/measure';
import { formatValue } from './format';
import { viewerRef } from './viewerRef';
import type { Value } from '../measure/measure';

const SEVERITIES: { id: Severity; label: string }[] = [
  { id: 'info', label: 'Info' },
  { id: 'check', label: 'Check' },
  { id: 'critical', label: 'Critical' },
];

/** The callout's value in the session units: "Ø 6.350 mm". */
/**
 * The callout's name (user request): the author's, or by default its measurement type and value,
 * e.g. "Hole diameter Ø 8.000 mm", "6× Ø 8.000 on Ø 75.000 mm B.C.", "Note".
 */
export function calloutName(c: Callout, u: Units): string {
  if (c.name) return c.name;
  const v = c.value;
  if (v && c.tool === 'pattern') return patternText(c, u);
  if (v) return `${v.title} ${valueText(c, u)}`;
  return calloutTitle(c);
}

function patternText(c: Callout, u: Units): string {
  const v = c.value!;
  const n = v.values.find((x) => x.key === 'count')?.v;
  const hole = v.values.find((x) => x.key === 'holeDiameter');
  const eq = v.values.find((x) => x.key === 'spacing')?.v === 'Equal';
  // "6× Ø 8.000 on Ø 75.000 mm B.C., EQ SP": the unit once, at the end.
  const holeText = hole ? formatValue(hole, u).replace(/\s*(mm|in|")$/, '') : '';
  return `${n}× ${holeText} on ${formatValue(v.primary, u)} B.C.${eq ? ', EQ SP' : ''}`;
}

/** The name, with the tolerance after it when the callout has one. */
export function calloutLabel(c: Callout, u: Units): string {
  const tol = c.value ? tolText(c, u) : '';
  return `${calloutName(c, u)}${tol ? ` ${tol}` : ''}`;
}

/**
 * A callout as plain text lines (drawing views show these in a box beside the number): the value
 * with its tolerance (a hole pattern as "6× Ø8 on Ø75 B.C."), then the note.
 */
export function calloutLines(c: Callout, u: Units): string[] {
  const lines = [calloutLabel(c, u)];
  if (c.note) lines.push(c.note);
  return lines;
}

function valueText(c: Callout, u: Units): string {
  return c.value ? `${c.value.approx ? '≈ ' : ''}${formatValue(c.value.primary, u)}` : '';
}

/** Tolerance numbers in the units the user reads: display length units, or degrees for angles. */
function tolScale(c: Callout, u: Units): { toUser: (v: number) => number; fromUser: (v: number) => number; unit: string; isAngle: boolean } {
  if (c.value?.primary.q === 'angle') return { toUser: (v) => (v * 180) / Math.PI, fromUser: (v) => (v * Math.PI) / 180, unit: '°', isAngle: true };
  const f = u.display === 'in' ? 25.4 : 1;
  return { toUser: (v) => v / f, fromUser: (v) => v * f, unit: u.display, isAngle: false };
}

export function tolText(c: Callout, u: Units): string {
  const s = tolScale(c, u);
  const d = s.isAngle ? Math.min(u.decimals, 3) : u.decimals;
  return toleranceText(c.tol, (v) => `${s.toUser(v).toFixed(d)}${s.isAngle ? '°' : ''}`);
}

function Balloon({ c, small }: { c: Callout; small?: boolean }) {
  return (
    <span class={`balloon-chip sev-${c.severity}${small ? ' small' : ''}${c.by === 'machinist' ? ' by-machinist' : ''}`} aria-hidden="true">
      {c.n}
    </span>
  );
}

// ---------------------------------------------------------------- editor

export function CalloutEditor() {
  const editing = useStore((s) => s.calloutUi.editing);
  const c = useStore((s) => s.manifest.callouts?.find((x) => x.id === s.calloutUi.editing));
  const units = useStore((s) => s.sessionUnits);
  const files = useStore((s) => s.manifest.files);
  const hasModel = files.some((f) => !isPrintType(f.type));
  const hasPrints = files.some((f) => isPinnable(f.type));
  const pinName = files.find((f) => f.id === c?.pin?.file)?.name;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing) return;
    box.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [editing]);
  if (!editing || !c) return null;
  const close = () => store.dispatch({ type: 'callout/ui', ui: { editing: null } });
  const update = (patch: Partial<Callout>) => store.dispatch({ type: 'callout/update', id: c.id, patch });
  const s = tolScale(c, units);
  const tol: Tolerance = c.tol ?? { kind: 'none' };
  const setTol = (t: Partial<Tolerance>) => update({ tol: { ...tol, ...t } });
  const numIn = (key: 'plus' | 'minus' | 'upper' | 'lower', label: string) => (
    <label class="tol-field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step="any"
        value={tol[key] === undefined ? '' : String(+s.toUser(tol[key]!).toFixed(6))}
        onChange={(e) => {
          const v = parseFloat(e.currentTarget.value);
          setTol({ [key]: Number.isFinite(v) ? s.fromUser(key === 'plus' || key === 'minus' ? Math.abs(v) : v) : undefined });
        }}
        data-testid={`tol-${key}`}
      />
      <em>{s.unit}</em>
    </label>
  );
  const nominal = typeof c.value?.primary.v === 'number' ? (c.value.primary.v as number) : undefined;

  return (
    <div class="share-backdrop" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="share-panel callout-editor" role="dialog" aria-modal="true" aria-labelledby="callout-editor-h" ref={box} data-testid="callout-editor">
        <div class="share-head">
          <h2 id="callout-editor-h">
            <Balloon c={c} /> {calloutTitle(c)}
            {c.value && <span class="editor-value"> · {valueText(c, units)}</span>}
          </h2>
          <button type="button" class="btn icon small" aria-label="Close" onClick={close} data-testid="callout-done-x">
            ×
          </button>
        </div>
        {c.by === 'machinist' && <p class="share-note">Added in Machinist View.</p>}
        <label class="share-title">
          <span>Name</span>
          <input
            type="text"
            value={c.name ?? ''}
            maxLength={NAME_MAX}
            placeholder={calloutName({ ...c, name: undefined }, units)}
            onInput={(e) => update({ name: e.currentTarget.value.trim() ? e.currentTarget.value.slice(0, NAME_MAX) : undefined })}
            data-testid="callout-name"
          />
        </label>
        <label class="share-title">
          <span>
            Note <em class="count">{c.note.length}/{NOTE_MAX}</em>
          </span>
          <textarea rows={3} maxLength={NOTE_MAX} value={c.note} onInput={(e) => update({ note: e.currentTarget.value })} placeholder={c.kind === 'note' ? 'What should the machinist know here?' : 'e.g. Ream after heat treat'} data-testid="callout-note" />
        </label>

        {c.kind === 'measure' && (
          <div class="editor-group">
            <div class="display-label">Tolerance</div>
            <div class="segmented" role="radiogroup" aria-label="Tolerance">
              {(
                [
                  ['none', 'None'],
                  ['pm', '±'],
                  ['limit', 'Limits'],
                ] as const
              ).map(([k, label]) => (
                <button
                  type="button"
                  key={k}
                  role="radio"
                  aria-checked={tol.kind === k}
                  class={tol.kind === k ? 'on' : ''}
                  data-testid={`tol-kind-${k}`}
                  onClick={() => setTol(k === 'limit' && tol.upper === undefined && nominal !== undefined ? { kind: k, upper: nominal, lower: nominal } : { kind: k })}
                >
                  {label}
                </button>
              ))}
            </div>
            {tol.kind === 'pm' && (
              <div class="tol-row">
                {numIn('plus', '+')}
                {numIn('minus', '−')}
              </div>
            )}
            {tol.kind === 'limit' && (
              <div class="tol-row">
                {numIn('upper', 'Upper')}
                {numIn('lower', 'Lower')}
              </div>
            )}
            <label class="share-title">
              <span>Spec (thread, fit, finish)</span>
              <input type="text" maxLength={200} value={tol.spec ?? ''} placeholder="e.g. H7, M6×1, Ra 1.6" onInput={(e) => setTol({ spec: e.currentTarget.value })} data-testid="tol-spec" />
            </label>
          </div>
        )}

        <div class="editor-group">
          <div class="display-label">Severity</div>
          <div class="segmented" role="radiogroup" aria-label="Severity">
            {SEVERITIES.map((sv) => (
              <button type="button" key={sv.id} role="radio" aria-checked={c.severity === sv.id} class={`${c.severity === sv.id ? 'on' : ''} sev-${sv.id}`} onClick={() => update({ severity: sv.id })} data-testid={`severity-${sv.id}`}>
                {sv.label}
              </button>
            ))}
          </div>
        </div>

        {isOn3d(c) && hasModel && (
        <div class="editor-group">
          <div class="display-label">View</div>
          <p class="share-note">Tapping this callout turns the camera to the view saved with it: the view when it was made.</p>
          <button
            type="button"
            class="btn"
            data-testid="callout-use-view"
            onClick={() => {
              const v = viewerRef.current?.savedView();
              if (v) update({ view: v });
            }}
          >
            Use the current view
          </button>
        </div>
        )}
        {hasPrints && (
          <div class="editor-group">
            <div class="display-label">On the prints</div>
            <p class="share-note">{c.pin ? `Pinned on ${pinName ?? 'a print'}, page ${c.pin.page}.` : 'Not on a print yet.'}</p>
            <div class="editor-row">
              <button type="button" class="btn" onClick={() => startPinning(c.id)} data-testid="callout-pin">
                {c.pin ? 'Move the pin' : 'Pin on a print'}
              </button>
              {c.pin && isOn3d(c) && (
                <button type="button" class="btn" onClick={() => update({ pin: undefined })} data-testid="callout-unpin">
                  Remove the pin
                </button>
              )}
            </div>
          </div>
        )}

        <div class="editor-actions">
          <button
            type="button"
            class="btn danger"
            data-testid="callout-delete"
            onClick={() => {
              store.dispatch({ type: 'callout/remove', id: c.id });
            }}
          >
            Delete callout
          </button>
          <button type="button" class="btn primary" onClick={close} data-testid="callout-done">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Author panel

export function AuthorPanel() {
  const open = useStore((s) => s.calloutUi.panel);
  const callouts = useStore(shownCallouts);
  const views = useStore((s) => s.manifest.views) ?? [];
  const notepad = useStore((s) => s.manifest.notepad) ?? '';
  const selected = useStore((s) => s.calloutUi.selected);
  const visible = useStore((s) => s.calloutUi.visible);
  const units = useStore((s) => s.sessionUnits);
  if (!open) return null;
  const close = () => store.dispatch({ type: 'callout/ui', ui: { panel: false } });
  return (
    <aside class="author-panel" aria-label="Callouts, notes and views" data-testid="author-panel">
      <div class="ap-head">
        <h2>Callouts and notes</h2>
        <button type="button" class="btn icon small" aria-label="Close panel" onClick={close} data-testid="author-panel-close">
          ×
        </button>
      </div>

      <ZeroSection />

      <section class="ap-section">
        <h3>Notes for the machinist</h3>
        <textarea
          rows={4}
          maxLength={NOTEPAD_MAX}
          value={notepad}
          placeholder="General notes: material, finish, quantity, anything not tied to one feature."
          onInput={(e) => store.dispatch({ type: 'notepad/set', text: e.currentTarget.value })}
          data-testid="notepad-edit"
        />
      </section>

      <section class="ap-section">
        <div class="ap-row">
          <h3>Callouts ({callouts.length})</h3>
          <div class="ap-tools">
            <button type="button" class="btn small" onClick={() => setAllCallouts(true)} data-testid="callouts-show-all" aria-pressed={visible}>
              Show all
            </button>
            <button type="button" class="btn small" onClick={() => setAllCallouts(false)} data-testid="callouts-hide-all" aria-pressed={!visible}>
              Hide all
            </button>
          </div>
        </div>
        {callouts.length === 0 ? (
          <p class="share-note">Measure something, then press <strong>Add callout</strong> on the result. Or pick the <strong>Note</strong> tool and tap the part.</p>
        ) : (
          <ol class="ap-list" data-testid="callout-list">
            {callouts.map((c, i) => (
              <li key={c.id} class={selected === c.id ? 'on' : ''} data-testid={`callout-row-${c.n}`}>
                <button type="button" class="ap-item" onClick={() => showCallout(c.id)} title="Show on the model">
                  <Balloon c={c} />
                  <span class="ap-text">
                    <span class="ap-title">
                      {c.name ?? calloutTitle(c)} {c.value && <strong>{valueText(c, units)}</strong>}
                      {c.outdated && <OutdatedBadge n={c.n} />}
                    </span>
                    {(c.note || c.tol) && <span class="ap-note">{[tolText(c, units), c.note].filter(Boolean).join(' · ')}</span>}
                  </span>
                </button>
                <span class="ap-actions">
                  <button type="button" class="btn icon small" aria-label={`Move callout ${c.n} up`} disabled={i === 0} onClick={() => store.dispatch({ type: 'callout/move', id: c.id, to: i - 1 })}>
                    ↑
                  </button>
                  <button type="button" class="btn icon small" aria-label={`Move callout ${c.n} down`} disabled={i === callouts.length - 1} onClick={() => store.dispatch({ type: 'callout/move', id: c.id, to: i + 1 })}>
                    ↓
                  </button>
                  {c.outdated && <MarkCorrect id={c.id} n={c.n} />}
                  <button type="button" class="btn icon small" aria-label={`Edit callout ${c.n}`} onClick={() => store.dispatch({ type: 'callout/ui', ui: { editing: c.id, selected: c.id } })} data-testid={`callout-edit-${c.n}`}>
                    ✎
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section class="ap-section">
        <div class="ap-row">
          <h3>Saved views ({views.length})</h3>
          <button
            type="button"
            class="btn small"
            data-testid="view-save"
            onClick={() => {
              const v = viewerRef.current?.savedView();
              if (v) store.dispatch({ type: 'views/add', view: { name: `View ${views.length + 1}`, ...v } });
            }}
          >
            Save current view
          </button>
        </div>
        <ul class="ap-views" data-testid="saved-views">
          {views.map((v, i) => (
            <li key={i}>
              <button type="button" class="btn small" onClick={() => store.dispatch({ type: 'fly/to', view: v })} title="Show this view" data-testid={`view-go-${i}`}>
                Show
              </button>
              <input type="text" value={v.name} maxLength={60} onInput={(e) => store.dispatch({ type: 'views/rename', index: i, name: e.currentTarget.value })} aria-label="View name" data-testid={`view-name-${i}`} />
              <button type="button" class="btn icon small" aria-label={`Delete view ${v.name}`} onClick={() => store.dispatch({ type: 'views/remove', index: i })}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

// ---------------------------------------------------------------- Machinist View

/** M13: the callout's file changed and it hasn't been checked since. */
function OutdatedBadge({ n }: { n: number }) {
  return (
    <span class="outdated-badge" title="Its file changed: check it, then edit it or mark it correct" data-testid={`callout-outdated-${n}`}>
      Outdated
    </span>
  );
}

function MarkCorrect({ id, n }: { id: string; n: number }) {
  return (
    <button
      type="button"
      class="btn small mark-correct"
      onClick={(e) => {
        e.stopPropagation();
        store.dispatch({ type: 'callout/update', id, patch: { outdated: false } });
      }}
      title="It's still right on the new file"
      data-testid={`callout-ok-${n}`}
    >
      ✓ Mark correct
    </button>
  );
}

export function CalloutStrip() {
  const mode = useStore((s) => s.mode);
  const callouts = useStore(shownCallouts);
  const selected = useStore((s) => s.calloutUi.selected);
  const visible = useStore((s) => s.calloutUi.visible);
  const units = useStore((s) => s.sessionUnits);
  const strip = useRef<HTMLDivElement>(null);
  // Keep the selected card in view (a balloon tap selects a card off screen).
  useEffect(() => {
    if (!selected) return;
    strip.current?.querySelector(`[data-id="${selected}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selected]);
  if (callouts.length === 0) return null;
  return (
    <div class="callout-strip" role="region" aria-label="Callouts" data-testid="callout-strip" ref={strip}>
      {/* One button, the first item of the list (user request): it scrolls with the cards and hides none of them. */}
      <button
        type="button"
        class={`strip-toggle${visible ? '' : ' off'}`}
        onClick={() => setAllCallouts(!visible)}
        aria-pressed={!visible}
        data-testid="callouts-toggle-all"
        title={visible ? 'Hide every balloon and see the whole part' : 'Show every balloon'}
      >
        <span class="st-eye" aria-hidden="true">
          {visible ? '◉' : '○'}
        </span>
        {visible ? 'Hide all' : 'Show all'}
      </button>
      {callouts.map((c) => (
        <div key={c.id} data-id={c.id} class={`callout-card sev-${c.severity}${selected === c.id ? ' on' : ''}`} data-testid={`callout-card-${c.n}`}>
          <button type="button" class="card-main" onClick={() => showCallout(c.id)} aria-label={`Callout ${c.n}: ${calloutLabel(c, units)}`}>
            <span class="card-head">
              <Balloon c={c} small />
              <span class={`card-title${c.name ? ' named' : ''}`} data-testid={`callout-name-${c.n}`}>
                {c.name ?? calloutTitle(c)}
              </span>
            </span>
            {c.value && (
              <span class="card-value" data-testid={`callout-value-${c.n}`}>
                {valueText(c, units)}
              </span>
            )}
            {c.tol && tolText(c, units) && <span class="card-tol">{tolText(c, units)}</span>}
            {c.note && <span class="card-note">{c.note}</span>}
            {c.by === 'machinist' && <span class="card-by">Added by machinist</span>}
            {c.outdated && <OutdatedBadge n={c.n} />}
          </button>
          {c.outdated && mode === 'author' && <MarkCorrect id={c.id} n={c.n} />}
          <button type="button" class="card-edit" aria-label={`Edit callout ${c.n}`} onClick={() => store.dispatch({ type: 'callout/ui', ui: { editing: c.id, selected: c.id } })} data-testid={`card-edit-${c.n}`}>
            ✎
          </button>
        </div>
      ))}
    </div>
  );
}

/** The author's general notes, under the camera controls; can be hidden so it's not in the way. */
export function NotepadBox() {
  const text = useStore((s) => s.manifest.notepad) ?? '';
  const shown = useStore((s) => s.calloutUi.notepad);
  if (!text.trim()) return null;
  return (
    <div class={`notepad-box ${shown ? '' : 'collapsed'}`} data-testid="notepad-box">
      <button type="button" class="notepad-toggle" aria-expanded={shown} onClick={() => store.dispatch({ type: 'callout/ui', ui: { notepad: !shown } })} data-testid="notepad-toggle">
        {shown ? 'Hide notes' : 'Notes'}
      </button>
      {shown && (
        <div class="notepad-text" data-testid="notepad-text">
          {text}
        </div>
      )}
    </div>
  );
}

/** Named views (V-7), for the machinist: a small dropdown under the camera controls. */
export function ViewsMenu() {
  const views = useStore((s) => s.manifest.views) ?? [];
  const [open, setOpen] = useState(false);
  if (views.length === 0) return null;
  return (
    <div class="views-menu" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button type="button" class="btn" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="views-toggle">
        Views ({views.length}) <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul class="views-list" data-testid="views-list">
          {views.map((v, i) => (
            <li key={i}>
              <button
                type="button"
                class="btn"
                onClick={() => {
                  setOpen(false);
                  store.dispatch({ type: 'fly/to', view: v });
                }}
                data-testid={`views-item-${i}`}
              >
                {v.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type { Value };

/**
 * The zero point (user request): what every coordinate is measured from. The part's box corner
 * (X, Y and Z min) unless the author picks another box corner, or a point on the model with the
 * Zero tool: a corner, a hole or circle centre, a face centre, or where two edges meet.
 */
function ZeroSection() {
  const origin = useStore((s) => s.manifest.origin);
  const units = useStore((s) => s.sessionUnits);
  const geo = useStore(currentGeometry);
  const tool = useStore((s) => s.measure.tool);
  if (!geo) return null;
  const corners = boxCorners(geo);
  const current = origin ?? { p: corners[0].p, label: `${corners[0].label} (default)` };
  const match = corners.find((c) => origin && c.p.every((v, i) => Math.abs(v - origin.p[i]) < 1e-9));
  // In model coordinates (not from the zero itself, which would read 0, 0, 0).
  const where = formatValue({ key: 'zero', label: '', q: 'point', v: current.p }, { ...units, origin: undefined });
  return (
    <section class="ap-section" data-testid="zero-section">
      <h3>Zero</h3>
      <p class="share-note" data-testid="zero-label">
        {current.label} · <span class="zero-where">{where}</span> in the model
      </p>
      <div class="editor-row">
        <select
          value={!origin ? corners[0].key : match?.key ?? ''}
          onChange={(e) => {
            const c = corners.find((x) => x.key === e.currentTarget.value);
            // Moves the STEP file's zero there too (src/zero/moveZero.ts).
            if (c) void setZero(c.key === corners[0].key ? undefined : { p: c.p, label: c.label });
          }}
          data-testid="zero-box"
          aria-label="Zero at a corner of the part's box"
        >
          {!match && origin && <option value="">{origin.label}</option>}
          {corners.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          class={`btn small${tool === 'zero' ? ' on' : ''}`}
          onClick={() => {
            store.dispatch({ type: 'measure/tool', tool: 'zero' });
            store.dispatch({ type: 'measure/picks', picks: [], hint: null });
          }}
          data-testid="zero-pick"
        >
          Pick on the model…
        </button>
      </div>
    </section>
  );
}
