import { useRef, useState } from "react";
import {
  type Answer,
  device,
  type Field,
  geo,
  grid,
  numeric,
  temporal,
  timeInput,
} from "../../builder";

type Props = {
  f: Field;
  answer: Answer;
  set: (value: Answer) => void;
  values: string[];
  labels: string[];
};
function Ink({ set }: { set: Props["set"] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  return (
    <div>
      <canvas
        className="ink"
        width="700"
        height="250"
        ref={canvas}
        aria-label="Draw here"
        onPointerDown={(e) => {
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const context = el.getContext("2d");
          if (!context) return;
          context.beginPath();
          context.lineWidth = 3;
          context.strokeStyle = "#1c2e29";
          context.moveTo(
            (e.nativeEvent.offsetX * el.width) / el.clientWidth,
            (e.nativeEvent.offsetY * el.height) / el.clientHeight,
          );
        }}
        onPointerMove={(e) => {
          const el = e.currentTarget;
          if (!el.hasPointerCapture(e.pointerId)) return;
          const context = el.getContext("2d");
          context?.lineTo(
            (e.nativeEvent.offsetX * el.width) / el.clientWidth,
            (e.nativeEvent.offsetY * el.height) / el.clientHeight,
          );
          context?.stroke();
          set("Drawn");
        }}
      />
      <button
        type="button"
        className="plain"
        onClick={() => {
          canvas.current?.getContext("2d")?.clearRect(0, 0, 700, 250);
          set("");
        }}
      >
        Clear
      </button>
    </div>
  );
}

function Capture({ f, answer, set }: Props) {
  const [error, report] = useState("");
  const fileType = (
    { image: "image/*", video: "video/*", audio: "audio/*", barcode: "image/*" } as Record<
      string,
      string
    >
  )[f.kind];
  async function load(file: File) {
    report("");
    set("");
    if (f.kind !== "barcode") {
      if (fileType && !file.type.startsWith(fileType.slice(0, -1)))
        return report("Choose a matching file type.");
      if (!file.size) return report("This file is empty.");
      set(`${f.kind} · ${Math.ceil(file.size / 1024)} KB`);
      return;
    }
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new () => {
          detect: (image: ImageBitmap) => Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (!Detector) return report("Scanning unavailable. Enter the code manually.");
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const [result] = await new Detector().detect(bitmap);
        if (!result?.rawValue) throw new Error();
        set(result.rawValue);
      } finally {
        bitmap.close();
      }
    } catch {
      report("Could not read this image. Enter the code manually.");
    }
  }
  return (
    <>
      {geo(f.kind) ? (
        <>
          <label>
            Latitude, longitude
            <textarea
              rows={3}
              maxLength={2000}
              value={answer}
              placeholder="12.9716, 77.5946"
              onChange={(e) => set(e.target.value)}
            />
          </label>
          {f.kind !== "geopoint" && (
            <small>
              Add at least {f.kind === "geotrace" ? 2 : 3} distinct points separated by semicolons.
            </small>
          )}
          <button
            type="button"
            onClick={() => {
              report("");
              if (!navigator.geolocation) return report("Location unavailable.");
              navigator.geolocation.getCurrentPosition(
                ({ coords }) =>
                  set(
                    [f.kind === "geopoint" ? "" : answer, `${coords.latitude}, ${coords.longitude}`]
                      .filter(Boolean)
                      .join("; "),
                  ),
                () => report("Location unavailable. Enter coordinates manually."),
                { timeout: 10000 },
              );
            }}
          >
            Use current location
          </button>
        </>
      ) : f.kind === "drawing" || f.kind === "signature" ? (
        <Ink set={set} />
      ) : (
        <>
          <label>
            {f.kind === "barcode" ? "Scan an image" : "Choose a sample file"}
            <input
              type="file"
              accept={fileType}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void load(file);
                else set("");
              }}
            />
          </label>
          {f.kind === "barcode" && (
            <label>
              Code
              <input value={answer} maxLength={400} onChange={(e) => set(e.target.value)} />
            </label>
          )}
        </>
      )}
      <small>Demo only. Files, drawings and coordinates stay on this device.</small>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Responses(props: Props) {
  const { f, values, labels, answer, set } = props;
  const list = Array.isArray(answer) ? answer : [];
  const [other, setOther] = useState("");
  if (f.kind === "note") return null;
  if (device(f.kind) || f.kind === "barcode") return <Capture {...props} />;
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
