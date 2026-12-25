import "./builder.css";
import {
  AudioLines,
  GitBranch,
  Languages,
  Phone,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Undo2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  blank,
  choices,
  type Field,
  type Form,
  formSchema,
  move,
  operators,
  toDraft,
  toForm,
} from "../../builder";
import { languages, type Survey } from "../../shared";
import { authClient } from "../auth";
import { example } from "../example";
import { Agent } from "./Agent";
import { Assist } from "./Assist";
import { Question } from "./Question";

export default function Studio({
  existing,
  template,
  live,
  assistant,
  onSave,
  refresh,
  request,
}: {
  existing?: Survey;
  template: boolean;
  live: boolean;
  assistant: boolean;
  onSave: (survey: Survey) => void;
  refresh: () => Promise<void>;
  request: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const [initial] = useState(() =>
    existing
      ? toForm(existing)
      : template
        ? toForm(example("English"))
        : toForm({ title: "", language: "English", questions: [""] }),
  );
  const [form, setForm] = useState(initial);
  const [history, setHistory] = useState<Form[]>([]);
  const [future, setFuture] = useState<Form[]>([]);
  const [dialog, setDialog] = useState<"agent" | "ai">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { refetch } = authClient.useSession();
  useEffect(() => {
    if (error) document.querySelector(".studio [role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const fields = form.fields;
  const saved = existing && JSON.stringify(form) === JSON.stringify(initial) ? existing.id : "";
  const validation = formSchema.safeParse(form);
  const valid = validation.data;
  const invalid = validation.error?.issues[0];
  const reason = !form.title.trim()
    ? "Enter a survey name."
    : fields.some((f) => !f.text.trim())
      ? "Write each question."
      : invalid?.code === "custom"
        ? invalid.message
        : "Complete the choices and conditions.";
  const readyForAI =
    valid ||
    fields.every((f) => !f.text.trim()) ||
    formSchema.safeParse({ ...form, title: "Draft" }).success;
  function change(patch: Partial<Form>) {
    setHistory([...history.slice(-49), form]);
    setFuture([]);
    setForm({ ...form, ...patch });
    setError("");
    setNotice("");
  }
  function travel(undo: boolean) {
    const previous = undo ? history : future;
    const next = previous.at(-1);
    if (!next) return;
    setHistory(undo ? history.slice(0, -1) : [...history, form]);
    setFuture(undo ? [...future, form] : future.slice(0, -1));
    setForm(next);
    setError("");
    setNotice("");
  }
  function insert(index: number, source?: Field) {
    const field = source ? { ...source, id: crypto.randomUUID() } : blank();
    change({ fields: fields.toSpliced(index, 0, field) });
    requestAnimationFrame(() =>
      document.getElementById(`field-${field.id}`)?.querySelector("textarea")?.focus(),
    );
  }
  function edit(index: number, next: Field) {
    const original = fields[index];
    if (!original) return;
    const updated = fields.with(index, next);
    // Keep rule references in sync when a choice is relabelled.
    if (
      next.options === original.options &&
      next.kind === original.kind &&
      next.max === original.max
    )
      return change({ fields: updated });
    change({
      fields: updated.map((f) => ({
        ...f,
        rules: f.rules.map((r) => {
          if (r.source !== next.id) return r;
          const choicesBefore = choices(original),
            choicesAfter = choices(next);
          const op = operators(next).includes(r.op) ? r.op : "equals";
          const value =
            choicesAfter.length && choicesAfter.length === choicesBefore.length
              ? (choicesAfter[choicesBefore.indexOf(r.value)] ?? r.value)
              : r.value;
          return { ...r, op, value };
        }),
      })),
    });
  }
  function reorder(from: number, to: number) {
    const next = move(fields, from, to);
    if (next === fields) {
      if (from !== to) setError("Keep a conditional question after the question it depends on.");
      return;
    }
    change({ fields: next });
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  function save() {
    if (!valid || saved) return;
    run(async () => onSave(await request<Survey>("surveys", toDraft(valid))));
  }
  return (
    <main className="workspace studio">
      <div className="heading">
        <div>
          <a href="#dashboard" className="return-link">
            All surveys
          </a>
          <h1>{existing ? "Survey details" : "New survey"}</h1>
        </div>
        <div className="builder-tools">
          <button
            className="icon"
            type="button"
            disabled={!history.length || busy}
            aria-label="Undo"
            onClick={() => travel(true)}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            type="button"
            disabled={!future.length || busy}
            aria-label="Redo"
            onClick={() => travel(false)}
          >
            <Redo2 />
          </button>
          <button
            className="assist"
            type="button"
            disabled={busy || !readyForAI}
            onClick={() => setDialog("ai")}
          >
            <Sparkles />
            Draft with AI
          </button>
          <button type="button" className="cta" disabled={!valid || !!saved || busy} onClick={save}>
            <Save />
            {saved ? "Saved" : existing ? "Save as copy" : "Save survey"}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="layout">
        <fieldset disabled={busy} className="editor">
          <div className="sheet fields">
            <label>
              Survey name
              <input
                maxLength={100}
                placeholder="Untitled survey"
                value={form.title}
                onChange={(e) => change({ title: e.target.value })}
              />
            </label>
            <label>
              <span>
                <Languages />
                Call language
              </span>
              <select
                value={form.language}
                onChange={(e) => {
                  const language = e.target.value as Form["language"];
                  const before = example(form.language).questions;
                  const after = example(language).questions;
                  change({
                    language,
                    fields: fields.map((f) => {
                      const translation = after[before.indexOf(f.text)];
                      return translation ? { ...f, text: translation } : f;
                    }),
                  });
                }}
              >
                {languages.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="row">
            <h2>Questions</h2>
            <small>{fields.length} / 10</small>
          </div>
          {fields.map((f, i) => (
            <Question
              key={f.id}
              fields={fields}
              index={i}
              change={(field) => edit(i, field)}
              move={reorder}
              duplicate={() => insert(i + 1, f)}
              remove={() => change({ fields: fields.filter((item) => item.id !== f.id) })}
            />
          ))}
          <button
            type="button"
            className="add-field"
            disabled={fields.length >= 10}
            onClick={() => insert(fields.length)}
          >
            <Plus />
            Add question
          </button>
          {!valid && <p className="validation">{reason}</p>}
          {existing && !saved && (
            <p>Saving a copy keeps earlier responses with the original questions.</p>
          )}
        </fieldset>
        <aside>
          <section className="preview">
            <span>
              <AudioLines />
              Agent demo
            </span>
            <h2>{form.title || "Untitled survey"}</h2>
            <p>
              {form.language} · {fields.length} {fields.length === 1 ? "question" : "questions"}
            </p>
            <button type="button" disabled={!valid || busy} onClick={() => setDialog("agent")}>
              Try the agent
            </button>
            <p>{valid ? "No call charges or saved answers." : reason}</p>
          </section>
          <section className="sheet outline">
            <h2>Call flow</h2>
            <ol>
              {fields.map((f, i) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() =>
                      document.getElementById(`field-${f.id}`)?.querySelector("textarea")?.focus()
                    }
                  >
                    <b>{i + 1}</b>
                    <span>{f.text || "Untitled question"}</span>
                    {f.rules.length > 0 && <GitBranch aria-label="Conditional" />}
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <div className="note">
            {!live
              ? "Phone calls are off for this account."
              : !saved
                ? "Save the survey before placing a call."
                : "Only call people who agreed to take part."}
          </div>
          {live && saved && (
            <form
              className="sheet phone"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const phone = new FormData(form).get("phone");
                form.reset();
                run(async () => {
                  await request(`surveys/${saved}/calls`, {
                    id: crypto.randomUUID(),
                    mode: "phone",
                    phone,
                    consent: true,
                  });
                  await refresh();
                  setNotice("Call submitted. Refresh results after the call.");
                });
              }}
            >
              <label>
                Phone number
                <input
                  name="phone"
                  type="tel"
                  placeholder="+91…"
                  required
                  pattern="[+][1-9][0-9]{7,14}"
                />
              </label>
              <label>
                <input type="checkbox" required /> This person agreed to receive a call.
              </label>
              <button type="submit" disabled={busy}>
                <Phone />
                Place paid call
              </button>
            </form>
          )}
        </aside>
      </div>
      {dialog === "agent" && valid && <Agent form={valid} close={() => setDialog(undefined)} />}
      {dialog === "ai" && (
        <Assist
          form={form}
          remote={assistant}
          generate={(input) => request<Form>("assist", input)}
          close={() => setDialog(undefined)}
          apply={(proposal) => {
            change(proposal);
            setDialog(undefined);
          }}
        />
      )}
    </main>
  );
}
