import { Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type Discussion,
  instructions,
  type ProposalRequest,
  parseProposal,
} from "../../assistant";
import { comparisons, type Form, fieldNames } from "../../builder";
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
  chat,
  close,
  apply,
}: {
  form: Form;
  remote?: string;
  generate: (input: ProposalRequest, signal: AbortSignal) => Promise<Form>;
  chat: (input: Discussion, signal: AbortSignal) => Promise<{ content: string }>;
  close: () => void;
  apply: (form: Form) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [talking, setTalking] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Discussion["messages"]>([]);
  const transcript = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => {
    if (talking && messages.length && transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [messages, talking]);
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
    <Dialog title={talking ? "Survey assistant" : "Draft with AI"} close={close}>
      {remote && (
        <div className="assist-modes">
          {["Draft", "Chat"].map((label, i) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              aria-pressed={talking === Boolean(i)}
              onClick={() => {
                setTalking(Boolean(i));
                setError("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {talking ? (
        <>
          <p>
            Ask about wording, question order or skip logic. Closing this window clears the
            conversation.
          </p>
          {messages.length > 0 && (
            <>
              <div role="log" className="design-chat" ref={transcript}>
                {messages.map((m, i) => (
                  <div key={String(i + 1)}>
                    <strong>{m.role === "user" ? "You" : "Assistant"}</strong>
                    {m.content}
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="plain"
                disabled={busy}
                onClick={() => {
                  const suggestion = messages.at(-1)?.content ?? "";
                  if (suggestion.length > 1600) {
                    setError("Ask for a shorter suggestion or copy part of the reply into Draft.");
                    return;
                  }
                  setPrompt(suggestion);
                  setProposal(undefined);
                  setTalking(false);
                  setError("");
                }}
              >
                Use last reply as draft instructions
              </button>
            </>
          )}
        </>
      ) : (
        <p>
          Describe a new survey or ask for changes in {form.language}. Review the proposal before
          applying it.
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setError("");
          const controller = new AbortController();
          job.current = controller;
          try {
            if (talking) {
              const next: Discussion["messages"] = [
                ...messages.slice(-6),
                { role: "user", content: question.trim() },
              ];
              const { content } = await chat({ current, messages: next }, controller.signal);
              setMessages([...next, { role: "assistant", content }]);
              setQuestion("");
              return;
            }
            setProposal(undefined);
            const input = { current, prompt: prompt.trim() };
            const result = remote
              ? await generate(input, controller.signal)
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
          {talking ? "Message" : "Instructions"}
          <textarea
            rows={talking ? 2 : 4}
            placeholder={
              talking
                ? "How can I make the last question less leading?"
                : "Ask about water access. If collection takes over 30 minutes, ask what causes the delay."
            }
            maxLength={1600}
            required
            disabled={busy}
            value={talking ? question : prompt}
            onChange={(e) => {
              if (talking) return setQuestion(e.target.value);
              setPrompt(e.target.value);
              setProposal(undefined);
            }}
          />
        </label>
        {remote ? (
          <p className="assist-destination">
            <strong>{remote}</strong>
            <br />
            Sends your survey and {talking ? "up to four turns of chat" : "instructions"} to this
            model. Leave out personal data.
          </p>
        ) : (
          <p>
            {local === "checking"
              ? "Checking for on-device AI…"
              : local === "available"
                ? "Uses this browser’s on-device model."
                : ready
                  ? "Generating a draft will download the browser’s on-device model."
                  : "Connect Sarvam or a custom endpoint to use the assistant."}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <a className="return-link" href="#models">
            AI models
          </a>
          <button
            className="cta"
            type="submit"
            disabled={busy || !ready || !(talking ? question : prompt).trim()}
          >
            {talking ? <Send /> : <Sparkles />}
            {talking
              ? busy
                ? "Sending…"
                : "Send"
              : busy
                ? "Drafting…"
                : proposal
                  ? "Generate again"
                  : "Generate draft"}
          </button>
        </div>
      </form>
      {!talking && proposal && (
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
