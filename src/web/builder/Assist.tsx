import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { instructions, type ProposalRequest, parseProposal } from "../../assistant";
import { comparisons, type Form, fieldNames } from "../../builder";
import type { Workspace } from "../../shared";
import { Dialog } from "./Dialog";

type LocalModel = {
  availability(): Promise<string>;
  create(): Promise<{ prompt: (s: string) => Promise<string>; destroy: () => void }>;
};
async function localDraft(model: LocalModel, input: ProposalRequest) {
  const session = await model.create();
  try {
    const raw = await session.prompt(`${instructions}\n${JSON.stringify(input)}`);
    return parseProposal(raw, input.current.language);
  } finally {
    session.destroy();
  }
}

export function Assist({
  form,
  remote,
  generate,
  close,
  apply,
}: {
  form: Form;
  remote: Workspace["assistant"];
  generate: (input: ProposalRequest) => Promise<Form>;
  close: () => void;
  apply: (form: Form) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [proposal, setProposal] = useState<Form>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const model = (window as { LanguageModel?: LocalModel }).LanguageModel;
  const [local, setLocal] = useState("checking");
  useEffect(() => {
    if (remote) return;
    if (!model) {
      setLocal("unavailable");
      return;
    }
    model
      .availability()
      .then(setLocal)
      .catch(() => setLocal("unavailable"));
  }, [remote]);
  const ready = remote || (model && ["available", "downloadable", "downloading"].includes(local));
  const current = { ...form, fields: form.fields.filter((f) => f.text.trim()) };
  return (
    <Dialog title="Draft with AI" close={close}>
      <p>
        Describe a new survey or ask for changes in {form.language}. Review the proposal before
        applying it.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setError("");
          setProposal(undefined);
          try {
            const input = { current, prompt: prompt.trim() };
            const result = remote
              ? await generate(input)
              : model
                ? await localDraft(model, input)
                : undefined;
            setProposal(result);
          } catch (e) {
            setError(
              remote && e instanceof Error
                ? e.message
                : "Could not generate a valid draft on this device. Try a shorter request.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Instructions
          <textarea
            rows={4}
            placeholder="Ask about water access. If collection takes over 30 minutes, ask what causes the delay."
            maxLength={1600}
            required
            disabled={busy}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setProposal(undefined);
            }}
          />
        </label>
        {remote ? (
          <p>The prompt and current survey go to {remote}. Leave out personal data.</p>
        ) : (
          <p>
            {local === "checking"
              ? "Checking for on-device AI…"
              : local === "available"
                ? "Uses this browser’s on-device model."
                : ready
                  ? "Generating a draft will download the browser’s on-device model."
                  : "On-device AI is unavailable. Ask an administrator to enable Sarvam for your account."}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          {!ready && (
            <a
              className="return-link"
              href="https://github.com/SnoozeScript/boli/blob/main/SETUP.md#ai-drafting"
              target="_blank"
              rel="noreferrer"
            >
              Setup guide
            </a>
          )}
          <button className="cta" type="submit" disabled={busy || !ready || !prompt.trim()}>
            <Sparkles />
            {busy ? "Drafting…" : proposal ? "Generate again" : "Generate draft"}
          </button>
        </div>
      </form>
      {proposal && (
        <section>
          <h3>{proposal.title}</h3>
          <p>This replaces your current draft. You can undo the change before saving.</p>
          <ol className="review">
            {proposal.fields.map((f) => (
              <li key={f.id}>
                {f.text}
                <small>
                  {fieldNames[f.kind]}
                  {f.required ? " · Required" : ""}
                  {f.options.length ? ` · ${f.options.join(", ")}` : ""}
                  {f.min !== undefined ? ` · min ${f.min}` : ""}
                  {f.max !== undefined ? ` · max ${f.max}` : ""}
                </small>
                {f.rules.length > 0 && (
                  <small>
                    Ask when{" "}
                    {f.rules
                      .map(
                        (r) =>
                          `Q${proposal.fields.findIndex((q) => q.id === r.source) + 1} ${comparisons[r.op]} ${r.value}`,
                      )
                      .join(f.match === "all" ? " and " : " or ")}
                  </small>
                )}
              </li>
            ))}
          </ol>
          <div className="dialog-actions">
            <button type="button" onClick={close}>
              Discard
            </button>
            <button className="cta" type="button" onClick={() => apply(proposal)}>
              Apply draft
            </button>
          </div>
        </section>
      )}
    </Dialog>
  );
}
