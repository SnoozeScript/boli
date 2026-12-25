import {
  ChevronDown,
  ChevronUp,
  Copy,
  GitBranch,
  GripVertical,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  choices,
  comparisons,
  type Field,
  hasValue,
  multipleOptions,
  operators,
  type Rule,
  types,
} from "../../builder";

function Logic({
  field,
  earlier,
  set,
}: {
  field: Field;
  earlier: Field[];
  set: (patch: Partial<Field>) => void;
}) {
  const rules = field.rules;
  const add = () => {
    const previous = earlier.at(-1);
    if (previous)
      set({
        rules: [...rules, { source: previous.id, op: "equals", value: choices(previous)[0] ?? "" }],
      });
  };
  return (
    <>
      {rules.length > 0 && (
        <div className="rules">
          <label>
            Ask when
            <select
              value={field.match}
              onChange={(e) => set({ match: e.target.value === "all" ? "all" : "any" })}
            >
              <option value="all">All conditions match</option>
              <option value="any">Any condition matches</option>
            </select>
          </label>
          {rules.map((rule, i) => {
            const source = earlier.find((f) => f.id === rule.source);
            if (!source) return null;
            const values = choices(source);
            const patch = (change: Partial<Rule>) =>
              set({ rules: rules.with(i, { ...rule, ...change }) });
            return (
              <div className="rule" key={String(i + 1)}>
                <select
                  aria-label={`Condition ${i + 1} question`}
                  value={rule.source}
                  onChange={(e) => {
                    const next = earlier.find((f) => f.id === e.target.value);
                    if (next)
                      patch({ source: next.id, op: "equals", value: choices(next)[0] ?? "" });
                  }}
                >
                  {earlier.map((f, j) => (
                    <option key={f.id} value={f.id}>
                      {j + 1}. {f.text || "Untitled question"}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`Condition ${i + 1} comparison`}
                  value={rule.op}
                  onChange={(e) =>
                    patch({ op: e.target.value as Rule["op"], value: values[0] ?? "" })
                  }
                >
                  {operators(source).map((op) => (
                    <option key={op} value={op}>
                      {comparisons[op]}
                    </option>
                  ))}
                </select>
                {hasValue(rule.op) &&
                  (values.length ? (
                    <select
                      aria-label={`Condition ${i + 1} value`}
                      value={rule.value}
                      onChange={(e) => patch({ value: e.target.value })}
                    >
                      {!values.includes(rule.value) && <option value="">Choose…</option>}
                      {values.map((v, j) => (
                        <option key={String(j + 1)} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={`Condition ${i + 1} value`}
                      type={source.kind === "number" ? "number" : "text"}
                      placeholder="Value"
                      value={rule.value}
                      maxLength={400}
                      onChange={(e) => patch({ value: e.target.value })}
                    />
                  ))}
                <button
                  type="button"
                  className="icon"
                  aria-label={`Remove condition ${i + 1}`}
                  onClick={() => set({ rules: rules.filter((_, j) => i !== j) })}
                >
                  <X />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {earlier.length > 0 && (
        <button type="button" className="plain" disabled={rules.length >= 5} onClick={add}>
          <GitBranch />
          Add condition
        </button>
      )}
    </>
  );
}

export function Question({
  fields,
  index,
  change,
  move,
  duplicate,
  remove,
}: {
  fields: Field[];
  index: number;
  change: (f: Field) => void;
  move: (from: number, to: number) => void;
  duplicate: () => void;
  remove: () => void;
}) {
  const f = fields[index];
  if (!f) return null;
  const n = index + 1;
  const set = (patch: Partial<Field>) => change({ ...f, ...patch });
  const referenced = fields.some((q) => q.rules.some((r) => r.source === f.id));
  return (
    <section
      className="field-card"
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
      <div className="field-bar">
        <button
          type="button"
          aria-label={`Focus question ${n} or drag to reorder`}
          onClick={(e) => e.currentTarget.closest("section")?.querySelector("textarea")?.focus()}
          draggable="true"
          className="grip"
          title="Drag to reorder"
          onDragStart={(e) => e.dataTransfer.setData("application/x-boli-question", String(index))}
        >
          <GripVertical />
          {String(n).padStart(2, "0")}
        </button>
        <select
          aria-label={`Question ${n} type`}
          value={f.kind}
          onChange={(e) => {
            const kind = e.target.value as Field["kind"];
            set({
              kind,
              options: multipleOptions(kind) ? (f.options.length ? f.options : ["", ""]) : [],
              min: undefined,
              max: kind === "rating" ? 5 : undefined,
            });
          }}
        >
          {Object.entries(types).map(([v, name]) => (
            <option value={v} key={v}>
              {name}
            </option>
          ))}
        </select>
        <div className="field-tools">
          <button
            type="button"
            aria-label={`Move question ${n} up`}
            disabled={!index}
            onClick={() => move(index, index - 1)}
          >
            <ChevronUp />
          </button>
          <button
            type="button"
            aria-label={`Move question ${n} down`}
            disabled={n === fields.length}
            onClick={() => move(index, index + 1)}
          >
            <ChevronDown />
          </button>
          <button
            type="button"
            aria-label={`Duplicate question ${n}`}
            disabled={fields.length === 10}
            onClick={duplicate}
          >
            <Copy />
          </button>
          <button
            type="button"
            aria-label={`Delete question ${n}`}
            disabled={fields.length === 1 || referenced}
            onClick={remove}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      <textarea
        rows={2}
        aria-label={`Question ${n}`}
        value={f.text}
        placeholder="What should the agent ask?"
        maxLength={400}
        onChange={(e) => set({ text: e.target.value })}
      />
      {multipleOptions(f.kind) && (
        <div className="options">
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
        </div>
      )}
      {f.kind === "number" && (
        <div className="row limits">
          {(["min", "max"] as const).map((k) => (
            <label key={k}>
              {k === "min" ? "Minimum" : "Maximum"}
              <input
                type="number"
                step="any"
                placeholder="No limit"
                value={f[k] ?? ""}
                onChange={(e) => set({ [k]: e.target.value ? Number(e.target.value) : undefined })}
              />
            </label>
          ))}
        </div>
      )}
      {f.kind === "rating" && (
        <label className="limits">
          Scale
          <select value={f.max} onChange={(e) => set({ max: Number(e.target.value) })}>
            <option value={5}>1 to 5</option>
            <option value={10}>1 to 10</option>
          </select>
        </label>
      )}
      <div className="field-foot">
        <Logic field={f} earlier={fields.slice(0, index)} set={set} />
        <label>
          <input
            type="checkbox"
            checked={f.required}
            onChange={(e) => set({ required: e.target.checked })}
          />
          Required
        </label>
      </div>
      {referenced && (
        <small>Used in a later condition. Remove that condition before deleting.</small>
      )}
    </section>
  );
}
