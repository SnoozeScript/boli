import { ArrowDown, ArrowUp, GitBranch, Plus, X } from "lucide-react";
import {
  automatic,
  canCompare,
  choices,
  comparisons,
  countOp,
  type Field,
  type Group,
  hasValue,
  makeRule,
  multiValue,
  numeric,
  operators,
  type Route,
  type Rule,
  ruleError,
  temporal,
  timeInput,
} from "../../builder";

export const questionName = (fields: Field[], id: string) => {
  if (id === "@end") return "End survey";
  const i = fields.findIndex((f) => f.id === id);
  return i === -1 ? "Missing question" : `Q${i + 1} · ${fields[i]?.text || "Untitled"}`;
};
type Condition = Group & { groups?: Group[] };
export function describe(group: Condition, fields: Field[], local?: string): string {
  const clauses = group.rules.map((r) => {
    const subject = r.source === local ? "" : `Q${fields.findIndex((f) => f.id === r.source) + 1} `;
    const value = r.reference
      ? `Q${fields.findIndex((f) => f.id === r.reference) + 1}`
      : multiValue(r.op)
        ? r.values?.join(", ")
        : r.op === "between"
          ? `${r.value}–${r.upper ?? "?"}`
          : r.value;
    return `${subject}${comparisons[r.op]}${hasValue(r.op) ? ` ${value || "…"}` : ""}`;
  });
  clauses.push(...(group.groups ?? []).map((g) => `(${describe(g, fields, local)})`));
  return clauses.join(group.match === "all" ? " and " : " or ") || "Otherwise";
}

function Criterion({
  r,
  fields,
  sources,
  previous,
  update,
  remove,
  check,
}: {
  r: Rule;
  fields: Field[];
  sources: Field[];
  previous: Field[];
  update: (r: Rule) => void;
  remove: () => void;
  check: boolean;
}) {
  const source = sources.find((f) => f.id === r.source);
  if (!source)
    return (
      <button type="button" onClick={remove}>
        Remove broken rule
      </button>
    );
  const options = choices(source);
  const error = ruleError(r, source, previous);
  const comparable = previous.filter((f) => f.id !== source.id && canCompare(source, f));
  const type =
    countOp(r.op) || numeric(source.kind)
      ? "number"
      : temporal(source.kind)
        ? timeInput(source.kind)
        : "text";
  const operand = (upper = false) => {
    const key = upper ? "upper" : "value";
    const label = upper ? "Upper limit" : "Comparison value";
    const change = (value: string) => update({ ...r, [key]: value });
    return options.length && !countOp(r.op) ? (
      <select aria-label={label} value={r[key] ?? ""} onChange={(e) => change(e.target.value)}>
        <option value="">Select option</option>
        {options.map((v, i) => (
          <option key={String(i + 1)} value={v}>
            {v || "Untitled"}
          </option>
        ))}
      </select>
    ) : (
      <input
        aria-label={label}
        maxLength={400}
        type={type}
        step={type === "number" ? "any" : undefined}
        placeholder={upper ? "Upper limit" : "Value"}
        value={r[key] ?? ""}
        onChange={(e) => change(e.target.value)}
      />
    );
  };
  return (
    <div className="criterion">
      <div className="line">
        {!check && (
          <select
            aria-label="Source question"
            value={source.id}
            onChange={(e) => {
              const f = sources.find((f) => f.id === e.target.value);
              if (f) update(makeRule(f));
            }}
          >
            {sources.map((f) => (
              <option key={f.id} value={f.id}>
                {questionName(fields, f.id)}
              </option>
            ))}
          </select>
        )}
        <button type="button" aria-label="Remove condition" className="icon" onClick={remove}>
          <X />
        </button>
      </div>
      <div className="line">
        <select
          aria-label="Comparison"
          value={r.op}
          onChange={(e) => {
            const op = e.target.value as Rule["op"];
            update({
              source: r.source,
              op,
              value: hasValue(op) && !countOp(op) && !multiValue(op) ? (options[0] ?? "") : "",
              values: multiValue(op) ? [] : undefined,
            });
          }}
        >
          {operators(source).map((op) => (
            <option key={op} value={op}>
              {comparisons[op]}
            </option>
          ))}
        </select>
        {hasValue(r.op) && !multiValue(r.op) && !r.reference && operand()}
      </div>
      {r.op === "between" && operand(true)}
      {multiValue(r.op) && (
        <div className="condition-values">
          {options.map((v, i) => (
            <button
              type="button"
              key={String(i + 1)}
              aria-pressed={!!r.values?.includes(v)}
              onClick={() =>
                update({
                  ...r,
                  values: r.values?.includes(v)
                    ? r.values.filter((s) => s !== v)
                    : [...(r.values ?? []), v],
                })
              }
            >
              {v}
            </button>
          ))}
        </div>
      )}
      {hasValue(r.op) &&
        !multiValue(r.op) &&
        !countOp(r.op) &&
        r.op !== "between" &&
        comparable.length > 0 && (
          <select
            aria-label="Compare against"
            value={r.reference ?? ""}
            onChange={(e) => update({ ...r, reference: e.target.value || undefined })}
          >
            <option value="">Fixed value</option>
            {comparable.map((f) => (
              <option key={f.id} value={f.id}>
                {questionName(fields, f.id)}
              </option>
            ))}
          </select>
        )}
      {error && <small className="rule-error">{error}</small>}
    </div>
  );
}

type GroupProps = {
  value: Condition;
  fields: Field[];
  previous: Field[];
  sources: Field[];
  set: (g: Condition) => void;
  check?: boolean;
  nested?: boolean;
};
export function Conditions({
  value,
  fields,
  previous,
  sources,
  set,
  check = false,
  nested = false,
}: GroupProps) {
  const { match, rules, groups = [] } = value;
  const last = sources.at(-1);
  if (!last) return <small>Add an earlier question to use this condition.</small>;
  return (
    <div className="condition-group">
      {rules.length + groups.length > 1 && (
        <div className="line">
          <small>Match</small>
          {(["all", "any"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={match === m}
              onClick={() => set({ ...value, match: m })}
            >
              {m === "all" ? "All · AND" : "Any · OR"}
            </button>
          ))}
        </div>
      )}
      {rules.map((r, i) => (
        <Criterion
          key={String(i + 1)}
          r={r}
          fields={fields}
          sources={sources}
          previous={previous}
          check={check}
          update={(next) => set({ ...value, rules: rules.with(i, next) })}
          remove={() => set({ ...value, rules: rules.toSpliced(i, 1) })}
        />
      ))}
      {groups.map((g, i) => (
        <Conditions
          key={String(i + 1)}
          fields={fields}
          value={g}
          sources={sources}
          previous={previous}
          nested
          set={(updated) =>
            set({
              ...value,
              groups: updated.rules.length ? groups.with(i, updated) : groups.toSpliced(i, 1),
            })
          }
        />
      ))}
      <div className="line">
        <button
          type="button"
          className="plain"
          disabled={rules.length >= 8}
          onClick={() => set({ ...value, rules: [...rules, makeRule(last)] })}
        >
          <Plus />
          {check ? "Add check" : "Add condition"}
        </button>
        {!nested && !check && (
          <button
            className="plain"
            type="button"
            disabled={groups.length >= 4}
            onClick={() =>
              set({ ...value, groups: [...groups, { match: "any", rules: [makeRule(last)] }] })
            }
          >
            <Plus />
            Group
          </button>
        )}
      </div>
    </div>
  );
}
export type EditorProps = { fields: Field[]; field: Field; set: (patch: Partial<Field>) => void };
export function LogicEditor({ field: f, fields, set }: EditorProps) {
  const index = fields.findIndex((q) => q.id === f.id);
  const previous = fields.slice(0, index),
    later = fields.slice(index + 1);
  const routes = f.routes ?? [];
  const destinations = [...later.map((q) => q.id), "@end"];
  const fallback = routes.some((r) => !r.rules.length && !r.groups?.length);
  const input = { fields, previous };
  function add(otherwise: boolean) {
    const route: Route = {
      to: later[0]?.id ?? "@end",
      match: "all",
      rules: otherwise ? [] : [makeRule(f)],
    };
    set({ routes: routes.toSpliced(fallback ? routes.length - 1 : routes.length, 0, route) });
  }
  return (
    <div className="logic-editor">
      {index > 0 && (
        <section>
          {f.sectionIf && (
            <>
              <h3>Section condition</h3>
              <Conditions
                {...input}
                sources={previous}
                nested
                value={f.sectionIf}
                set={(g) => set({ sectionIf: g.rules.length ? g : undefined })}
              />
            </>
          )}
          <h3>Ask this question if</h3>
          <Conditions
            {...input}
            sources={previous}
            value={{ match: f.match, rules: f.rules, groups: f.groups }}
            set={(g) => set({ match: g.match, rules: g.rules, groups: g.groups })}
          />
        </section>
      )}
      <section>
        <h3>
          <GitBranch />
          After this question
        </h3>
        <small>First matching link wins. Without a match, continue in order.</small>
        {routes.map((route, i) => {
          const update = (patch: Partial<Route>) =>
            set({ routes: routes.with(i, { ...route, ...patch }) });
          const otherwise = !route.rules.length && !route.groups?.length;
          return (
            <div key={String(i + 1)} className="route">
              <div className="line">
                <b>{otherwise ? "Otherwise" : `If · ${i + 1}`}</b>
                {!otherwise && (
                  <>
                    <button
                      className="icon"
                      type="button"
                      aria-label="Move link up"
                      disabled={!i}
                      onClick={() =>
                        set({ routes: routes.toSpliced(i, 1).toSpliced(i - 1, 0, route) })
                      }
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="icon"
                      type="button"
                      aria-label="Move link down"
                      disabled={i >= routes.length - (fallback ? 2 : 1)}
                      onClick={() =>
                        set({ routes: routes.toSpliced(i, 1).toSpliced(i + 1, 0, route) })
                      }
                    >
                      <ArrowDown />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="icon"
                  aria-label="Delete link"
                  onClick={() => set({ routes: routes.toSpliced(i, 1) })}
                >
                  <X />
                </button>
              </div>
              {!otherwise && (
                <Conditions
                  {...input}
                  value={route}
                  sources={[...previous, f]}
                  set={(g) => {
                    if (!g.rules.length && !g.groups?.length)
                      set({ routes: routes.toSpliced(i, 1) });
                    else update(g);
                  }}
                />
              )}
              <label>
                Go to
                <select
                  aria-label="Destination"
                  value={route.to}
                  onChange={(e) => update({ to: e.target.value })}
                >
                  {destinations.map((id) => (
                    <option key={id} value={id}>
                      {questionName(fields, id)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        })}
        <div className="line">
          <button type="button" disabled={routes.length >= 10} onClick={() => add(false)}>
            <Plus />
            Add link
          </button>
          {!fallback && (
            <button type="button" disabled={routes.length >= 10} onClick={() => add(true)}>
              Otherwise
            </button>
          )}
        </div>
      </section>
      {!automatic(f.kind) && f.kind !== "note" && (
        <>
          {!f.required && !!previous.length && (
            <section>
              <h3>Required if</h3>
              <Conditions
                {...input}
                sources={previous}
                value={f.requiredIf ?? { match: "all", rules: [] }}
                nested
                set={(g) => set({ requiredIf: g.rules.length ? g : undefined })}
              />
            </section>
          )}
          <section>
            <h3>Validate answer</h3>
            <Conditions
              {...input}
              check
              sources={[f]}
              value={{ match: f.checkMatch ?? "all", rules: f.checks ?? [] }}
              set={(g) => set({ checks: g.rules, checkMatch: g.match })}
            />
            <label>
              Validation message
              <input
                maxLength={200}
                placeholder="What should the respondent correct?"
                value={f.invalidMessage ?? ""}
                onChange={(e) => set({ invalidMessage: e.target.value })}
              />
            </label>
          </section>
        </>
      )}
    </div>
  );
}
