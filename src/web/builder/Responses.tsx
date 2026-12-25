import { useState } from "react";
import { type Answer, type Field, grid, numeric, temporal, timeInput } from "../../builder";

type Props = {
  f: Field;
  answer: Answer;
  set: (value: Answer) => void;
  values: string[];
  labels: string[];
};
export function Responses(props: Props) {
  const { f, values, labels, answer, set } = props;
  const list = Array.isArray(answer) ? answer : [];
  const [other, setOther] = useState("");
  if (f.kind === "note") return null;

  if (grid(f.kind))
    return (
      <div className="matrix-input">
        {f.rows?.map((row, i) => (
          <label key={row}>
            {row}
            <select
              aria-label={row}
              value={list[i] ?? ""}
              onChange={(e) =>
                set((f.rows ?? []).map((_, j) => (i === j ? e.target.value : (list[j] ?? ""))))
              }
            >
              <option value="">Select…</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
    );
  if (values.length) {
    const rank = f.kind === "rank";
    return (
      <>
        {rank && <p>Choose in order of preference. Tap a choice again to remove it.</p>}
        <div className="answer-options">
          {values.map((value, i) => {
            const active = Array.isArray(answer) ? list.includes(value) : value === answer;
            return (
              <button
                type="button"
                key={value}
                aria-pressed={active}
                onClick={() =>
                  set(
                    Array.isArray(answer)
                      ? active
                        ? list.filter((v) => v !== value)
                        : [...list, value]
                      : value,
                  )
                }
              >
                {rank && active ? `${list.indexOf(value) + 1}. ` : ""}
                {labels[i]}
              </button>
            );
          })}
        </div>
        {f.other && (
          <label>
            Other
            <input
              maxLength={70}
              value={other}
              onChange={(e) => {
                const text = e.target.value;
                setOther(text);
                const v = text.trim() ? `Other: ${text.trim()}` : "";
                set(
                  Array.isArray(answer)
                    ? [...list.filter((s) => !s.startsWith("Other: ")), ...(v ? [v] : [])]
                    : v,
                );
              }}
            />
          </label>
        )}
      </>
    );
  }
  if (f.kind === "long")
    return (
      <label>
        Your answer
        <textarea
          rows={4}
          maxLength={2000}
          value={answer}
          onChange={(e) => set(e.target.value)}
          placeholder="Type a test answer"
        />
      </label>
    );
  const number = numeric(f.kind);
  return (
    <>
      {f.kind === "range" && (
        <input
          type="range"
          aria-label="Range"
          min={f.min}
          max={f.max}
          step={f.step}
          value={answer || String(f.min)}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <label>
        Your answer
        <input
          type={
            temporal(f.kind)
              ? timeInput(f.kind)
              : f.kind === "phone"
                ? "tel"
                : f.kind === "email" || f.kind === "url"
                  ? f.kind
                  : "text"
          }
          inputMode={number ? "decimal" : undefined}
          placeholder="Type a test answer"
          autoComplete="off"
          value={answer}
          maxLength={2000}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {f.kind === "counter" && (
        <div className="line">
          <button type="button" onClick={() => set(String(Math.max(0, Number(answer || 0) - 1)))}>
            −1
          </button>
          <button type="button" onClick={() => set(String(Number(answer || 0) + 1))}>
            +1
          </button>
        </div>
      )}
    </>
  );
}
