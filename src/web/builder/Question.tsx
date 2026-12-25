import {
  AlignLeft,
  Calculator,
  CalendarClock,
  CalendarDays,
  Camera,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Compass,
  Copy,
  EyeOff,
  GitBranch,
  GripVertical,
  Hash,
  Link,
  ListFilter,
  ListOrdered,
  Mail,
  MapPin,
  Mic,
  Paperclip,
  Pencil,
  Pentagon,
  Percent,
  Phone,
  Plus,
  PlusSquare,
  Route,
  ScanBarcode,
  Search,
  Signature,
  SlidersHorizontal,
  SquareCheck,
  Star,
  StickyNote,
  Table2,
  TextCursorInput,
  ToggleLeft,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  automatic,
  dependsOn,
  device,
  type Field,
  grid,
  multipleOptions,
  numeric,
  types,
} from "../../builder";
import { describe } from "./Logic";
import { Details, ImportList, sectionLabel } from "./Settings";

export const icons = {
  url: Link,
  integer: Hash,
  decimal: Hash,
  percentage: Percent,
  range: SlidersHorizontal,
  counter: PlusSquare,
  bearing: Compass,
  time: Clock,
  datetime: CalendarClock,
  geopoint: MapPin,
  geotrace: Route,
  geoshape: Pentagon,
  barcode: ScanBarcode,
  image: Camera,
  audio: Mic,
  video: Video,
  file: Paperclip,
  signature: Signature,
  drawing: Pencil,
  matrix: Table2,
  score: Star,
  rank: ListOrdered,
  acknowledge: CheckCheck,
  note: StickyNote,
  hidden: EyeOff,
  calculate: Calculator,
  text: TextCursorInput,
  long: AlignLeft,
  number: Hash,
  rating: Star,
  yesno: ToggleLeft,
  single: CircleDot,
  multiple: SquareCheck,
  dropdown: ListFilter,
  date: CalendarDays,
  email: Mail,
  phone: Phone,
};
export function FieldPicker({
  insert,
  disabled,
}: {
  insert: (kind: Field["kind"]) => void;
  disabled: boolean;
}) {
  const [filter, setFilter] = useState("");

  const groups: Record<string, Field["kind"][]> = {
    Common: [
      "text",
      "long",
      "yesno",
      "single",
      "multiple",
      "dropdown",
      "number",
      "rating",
      "date",
      "email",
      "phone",
    ],
    "Numbers & scales": [
      "integer",
      "decimal",
      "percentage",
      "range",
      "counter",
      "bearing",
      "rank",
      "matrix",
      "score",
    ],
    "Date & details": ["time", "datetime", "url", "barcode"],
    "Survey logic": ["note", "acknowledge", "hidden", "calculate"],
    "Device inputs": [
      "geopoint",
      "geotrace",
      "geoshape",
      "image",
      "audio",
      "video",
      "file",
      "signature",
      "drawing",
    ],
  };
  const query = filter.trim().toLowerCase();
  const matches = Object.entries(groups)
    .map(([title, kinds]) => ({
      title,
      kinds: kinds.filter((k) => [types[k], k, title].join(" ").toLowerCase().includes(query)),
    }))
    .filter((g) => g.kinds.length);
  return (
    <section className="picker">
      <div className="field-search">
        <Search />
        <input
          type="search"
          placeholder="Find a field"
          aria-label="Find a field"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {!matches.length && <small>No matching fields</small>}
      {matches.map(({ title, kinds }) => (
        <details key={title + (query ? "-filtered" : "")} open={!!query || title === "Common"}>
          <summary>
            {title}
            <ChevronDown />
          </summary>
          {kinds.map((kind) => {
            const Icon = icons[kind];
            return (
              <button
                type="button"
                key={kind}
                disabled={disabled}
                title={device(kind) ? "Browser demo only" : types[kind]}
                onClick={() => insert(kind)}
              >
                <Icon />
                {types[kind]}
                <Plus className="picker-add" />
              </button>
            );
          })}
        </details>
      ))}
    </section>
  );
}
export function withType(f: Field, kind: Field["kind"]): Field {
  const noInput = automatic(kind) || kind === "note";
  return {
    ...f,
    kind,
    options: multipleOptions(kind) ? (f.options.length ? f.options : ["", ""]) : [],
    min: kind === "range" || kind === "percentage" || kind === "counter" ? 0 : undefined,
    max:
      kind === "rating" || kind === "score"
        ? 5
        : kind === "range"
          ? 10
          : kind === "percentage"
            ? 100
            : undefined,
    step: kind === "range" ? 1 : undefined,
    rows: grid(kind) ? (f.rows ?? ["", ""]) : undefined,
    calculation: undefined,
    defaultValue: undefined,
    required: noInput ? false : f.required,
    requiredIf: noInput ? undefined : f.requiredIf,
    checks: undefined,
    other: undefined,
  };
}
export function Question({
  fields,
  outline,
  active,
  select,
  openLogic,
  focus,
  index,
  change,
  move,
  duplicate,
  remove,
}: {
  fields: Field[];
  outline: boolean;
  active?: boolean;
  select?: () => void;
  openLogic?: () => void;
  focus: () => void;
  index: number;
  change: (f: Field) => void;
  move: (from: number, to: number) => void;
  duplicate: () => void;
  remove: () => void;
}) {
  const f = fields[index];
  if (!f) return null;
  const n = index + 1;
  const Icon = icons[f.kind];
  const set = (patch: Partial<Field>) => change({ ...f, ...patch });
  const referenced = fields.some((q) => q.id !== f.id && dependsOn(q, f.id));
  return (
    <section
      className="field-card"
      data-outline={outline}
      data-active={active}
      onFocus={select}
      id={`field-${f.id}`}
      aria-label={`Question ${n}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-boli-question")) e.preventDefault();
      }}
      onDrop={(e) => {
        const from = e.dataTransfer.getData("application/x-boli-question");
        if (from) {
          e.preventDefault();
          move(Number(from), index);
        }
      }}
    >
      {sectionLabel(fields, index) && <small className="section-name">{f.section}</small>}
      <div className="field-bar">
        <button
          type="button"
          aria-label={`Focus question ${n} or drag to reorder`}
          onClick={focus}
          draggable="true"
          className="grip"
          title="Drag to reorder"
          onDragStart={(e) => e.dataTransfer.setData("application/x-boli-question", String(index))}
        >
          <GripVertical />
          {String(n).padStart(2, "0")}
        </button>
        {outline ? (
          <button
            type="button"
            className="outline-row"
            onClick={focus}
            aria-label={`Edit question ${n}`}
          >
            <Icon aria-label={types[f.kind]} />
            <span>{f.text || "Untitled question"}</span>
            {f.required && <b title="Required">*</b>}
            {f.rules.length ||
            f.groups?.length ||
            f.sectionIf ||
            f.requiredIf ||
            f.routes?.length ? (
              <GitBranch aria-label="Conditional" />
            ) : null}
          </button>
        ) : (
          <div className="kind-control">
            <Icon />
            {types[f.kind]}
            <ChevronDown />
            <select
              aria-label={`Question ${n} type`}
              value={f.kind}
              onChange={(e) => change(withType(f, e.target.value as Field["kind"]))}
            >
              {Object.entries(types).map(([v, name]) => (
                <option value={v} key={v}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field-tools">
          <button
            type="button"
            title="Move up"
            aria-label={`Move question ${n} up`}
            disabled={!index}
            onClick={() => move(index, index - 1)}
          >
            <ChevronUp />
          </button>
          <button
            type="button"
            title="Move down"
            aria-label={`Move question ${n} down`}
            disabled={n === fields.length}
            onClick={() => move(index, index + 1)}
          >
            <ChevronDown />
          </button>
          <button
            type="button"
            title="Duplicate question"
            aria-label={`Duplicate question ${n}`}
            disabled={fields.length === 10}
            onClick={duplicate}
          >
            <Copy />
          </button>
          <button
            type="button"
            title={
              referenced
                ? "Remove dependent conditions before deleting this question"
                : "Delete question"
            }
            aria-label={`Delete question ${n}`}
            disabled={fields.length === 1 || referenced}
            onClick={remove}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      {!outline && (
        <>
          <textarea
            rows={1}
            aria-label={`Question ${n}`}
            value={f.text}
            placeholder="What should the agent ask?"
            maxLength={400}
            onChange={(e) => set({ text: e.target.value })}
          />
          <Details field={f} fields={fields} set={set} />
          {multipleOptions(f.kind) && (
            <div className="options">
              {f.kind === "matrix" && <small>Columns</small>}
              {f.options.map((v, i) => (
                <div className="row" key={String(i + 1)}>
                  <input
                    aria-label={`Choice ${i + 1}`}
                    value={v}
                    placeholder={`Choice ${i + 1}`}
                    maxLength={80}
                    onChange={(e) => set({ options: f.options.with(i, e.target.value) })}
                  />
                  <button
                    className="icon"
                    type="button"
                    aria-label={`Remove choice ${i + 1}`}
                    disabled={f.options.length <= 2}
                    onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}
                  >
                    <X />
                  </button>
                </div>
              ))}
              <button
                className="plain"
                type="button"
                disabled={f.options.length === 10}
                onClick={() => set({ options: [...f.options, ""] })}
              >
                <Plus />
                Add choice
              </button>
              <ImportList set={set} />
            </div>
          )}
          {numeric(f.kind) && !["calculate", "rating"].includes(f.kind) && (
            <div className="row limits">
              {(f.kind === "range"
                ? (["min", "max", "step"] as const)
                : (["min", "max"] as const)
              ).map((k) => (
                <label key={k}>
                  {k === "step" ? "Step" : k === "min" ? "Minimum" : "Maximum"}
                  <input
                    type="number"
                    step="any"
                    placeholder="No limit"
                    value={f[k] ?? ""}
                    onChange={(e) =>
                      set({ [k]: e.target.value ? Number(e.target.value) : undefined })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          {(f.kind === "rating" || f.kind === "score") && (
            <label className="limits">
              Scale
              <select value={f.max} onChange={(e) => set({ max: Number(e.target.value) })}>
                <option value={5}>1 to 5</option>
                <option value={10}>1 to 10</option>
              </select>
            </label>
          )}
          <div className="field-foot">
            <button
              type="button"
              className="plain edit-logic"
              aria-label={`Logic for question ${n}`}
              onClick={openLogic}
            >
              <GitBranch />
              Logic{f.rules.length || f.groups?.length ? ` · Ask if ${describe(f, fields)}` : ""}
              {f.routes?.length
                ? ` · ${f.routes.length} ${f.routes.length === 1 ? "link" : "links"}`
                : ""}
              {f.sectionIf ? ` · Section if ${describe(f.sectionIf, fields)}` : ""}
              {f.checks?.length ? " · Validation" : ""}
              {f.requiredIf ? " · Conditional requirement" : ""}
            </button>
            {!automatic(f.kind) && f.kind !== "note" && (
              <label>
                <input
                  type="checkbox"
                  checked={f.required}
                  onChange={(e) => set({ required: e.target.checked, requiredIf: undefined })}
                />
                Required
              </label>
            )}
          </div>
        </>
      )}
    </section>
  );
}
