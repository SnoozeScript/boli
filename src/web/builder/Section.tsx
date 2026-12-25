import { useState } from "react";
import { type Field, type Group, makeSection } from "../../builder";
import { Dialog } from "./Dialog";
import { Conditions, questionName } from "./Logic";
export function Section({
  fields,
  close,
  apply,
}: {
  fields: Field[];
  close: () => void;
  apply: (fields: Field[]) => void;
}) {
  const [start, setStart] = useState(0),
    [end, setEnd] = useState(fields.length - 1),
    [count, setCount] = useState(1);
  const [name, setName] = useState(fields[0]?.section ?? "");
  const [gate, setGate] = useState<Group>();
  const [countId, setCountId] = useState("");
  const earlier = fields.slice(0, start);
  const total = fields.length + (count - 1) * (end - start + 1);
  return (
    <Dialog title="Group questions" close={close}>
      <form
        className="section-form"
        onSubmit={(e) => {
          e.preventDefault();
          const rows = fields.slice(start, end + 1);
          apply([
            ...fields.slice(0, start),
            ...makeSection(rows, name.trim(), count, gate, countId),
            ...fields.slice(end + 1),
          ]);
          close();
        }}
      >
        <label>
          Section name
          <input
            maxLength={74}
            placeholder="Leave blank to ungroup"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          From
          <select
            aria-label="From"
            value={start}
            onChange={(e) => {
              setStart(Number(e.target.value));
              setGate(fields[Number(e.target.value)]?.sectionIf);
              setName(fields[Number(e.target.value)]?.section ?? "");
              setCountId("");
              setEnd(Math.max(end, Number(e.target.value)));
            }}
          >
            {fields.map((f, i) => (
              <option key={f.id} value={i}>
                {questionName(fields, f.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Through
          <select aria-label="Through" value={end} onChange={(e) => setEnd(Number(e.target.value))}>
            {fields.map(
              (f, i) =>
                i >= start && (
                  <option key={f.id} value={i}>
                    {questionName(fields, f.id)}
                  </option>
                ),
            )}
          </select>
        </label>
        <label>
          {countId ? "Maximum repetitions" : "Fixed repetitions"}
          <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={String(i + 1)}>{i + 1}</option>
            ))}
          </select>
        </label>
        {!!earlier.length && (
          <>
            <label>
              Repeat count
              <select
                aria-label="Repeat count"
                value={countId}
                onChange={(e) => setCountId(e.target.value)}
              >
                <option value="">Fixed</option>
                {earlier
                  .filter((f) => ["integer", "counter"].includes(f.kind))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {questionName(fields, f.id)}
                    </option>
                  ))}
              </select>
            </label>
            {!countId && (
              <div className="logic-editor">
                <b>Ask this section if</b>
                <Conditions
                  value={gate ?? { rules: [], match: "all" }}
                  sources={earlier}
                  fields={fields}
                  previous={earlier}
                  nested
                  set={(g) => setGate(g.rules.length ? g : undefined)}
                />
              </div>
            )}
          </>
        )}
        <small>
          Repeats create editable copies with their own internal links. {total} / 10 fields.
        </small>
        <button type="submit" className="cta" disabled={total > 10 || (count > 1 && !name.trim())}>
          Apply section
        </button>
      </form>
    </Dialog>
  );
}
