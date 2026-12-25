import { AudioLines, Mic, RotateCcw, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Answer, answerError, choices, type Field, type Form, visible } from "../../builder";
import { Dialog } from "./Dialog";

const locales: Record<Form["language"], string> = {
  English: "en-IN",
  Hindi: "hi-IN",
  Tamil: "ta-IN",
  Telugu: "te-IN",
  Bengali: "bn-IN",
  Marathi: "mr-IN",
  Gujarati: "gu-IN",
  Kannada: "kn-IN",
  Malayalam: "ml-IN",
  Punjabi: "pa-IN",
  Odia: "or-IN",
  Assamese: "as-IN",
};
const yesNo: Record<string, string[]> = {
  "hi-IN": ["हाँ", "नहीं"],
  "ta-IN": ["ஆம்", "இல்லை"],
  "te-IN": ["అవును", "కాదు"],
  "bn-IN": ["হ্যাঁ", "না"],
  "mr-IN": ["हो", "नाही"],
  "gu-IN": ["હા", "ના"],
  "kn-IN": ["ಹೌದು", "ಇಲ್ಲ"],
  "ml-IN": ["അതെ", "ഇല്ല"],
  "pa-IN": ["ਹਾਂ", "ਨਹੀਂ"],
  "or-IN": ["ହଁ", "ନା"],
  "as-IN": ["হয়", "নহয়"],
};
type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
};
type SpeechWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

function Turn({ f, lang, next }: { f: Field; lang: string; next: (a: Answer) => void }) {
  const [answer, setAnswer] = useState<Answer>(f.kind === "multiple" ? [] : "");
  const [message, setMessage] = useState("");
  const [listening, setListening] = useState(false);
  const mic = useRef<Recognition | null>(null);
  const audio = window.speechSynthesis;
  const speech = window as SpeechWindow;
  const Recognizer = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const values = choices(f);
  const labels = f.kind === "yesno" ? (yesNo[lang] ?? values) : values;
  const prompt = f.text + (labels.length ? ` ${labels.join(". ")}` : "");
  const speak = useCallback(() => {
    if (!audio) return;
    audio.cancel();
    const utterance = new SpeechSynthesisUtterance(prompt);
    utterance.lang = lang;
    utterance.rate = 0.94;
    utterance.onerror = (e) => {
      if (!["canceled", "interrupted"].includes(e.error))
        setMessage("Voice unavailable. You can still answer below.");
    };
    audio.speak(utterance);
  }, [prompt, lang]);
  useEffect(() => {
    speak();
    return () => audio?.cancel();
  }, [speak]);
  useEffect(
    () => () => {
      mic.current?.abort();
    },
    [],
  );
  function listen() {
    if (!Recognizer) return;
    if (listening) {
      mic.current?.abort();
      return;
    }
    audio?.cancel();
    setMessage("");
    const rec = new Recognizer();
    mic.current = rec;
    rec.lang = lang;
    rec.onend = () => setListening(false);
    rec.onerror = () => setMessage("Could not hear an answer. Try again or type it.");
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript.trim().replace(/[.।]$/, "") ?? "";
      if (!values.length) {
        setAnswer(said);
        return;
      }
      const match = values.find(
        (value, i) => value.toLowerCase() === said.toLowerCase() || labels[i] === said,
      );
      if (!match) {
        setMessage("Select a listed answer to continue.");
        return;
      }
      setAnswer((old) => (Array.isArray(old) ? [...new Set([...old, match])] : match));
    };
    try {
      rec.start();
      setListening(true);
    } catch {
      rec.onerror();
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const error = answerError(f, answer);
        if (error) return setMessage(error);
        next(typeof answer === "string" ? answer.trim() : answer);
      }}
    >
      <div className="agent-line">
        <span>
          <AudioLines /> Boli agent{" "}
          <button className="plain" type="button" disabled={!audio || listening} onClick={speak}>
            <Volume2 />
            Replay
          </button>
        </span>
        <p lang={lang}>{f.text}</p>
      </div>
      {values.length ? (
        <div className="answer-options">
          {values.map((value, i) => (
            <button
              type="button"
              key={value}
              aria-pressed={Array.isArray(answer) ? answer.includes(value) : value === answer}
              onClick={() =>
                setAnswer(
                  Array.isArray(answer)
                    ? answer.includes(value)
                      ? answer.filter((v) => v !== value)
                      : [...answer, value]
                    : value,
                )
              }
            >
              {labels[i]}
            </button>
          ))}
        </div>
      ) : f.kind === "long" ? (
        <label>
          Your answer
          <textarea
            rows={4}
            maxLength={2000}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Type a test answer"
          />
        </label>
      ) : (
        <label>
          Your answer
          <input
            type={
              f.kind === "date"
                ? "date"
                : f.kind === "phone"
                  ? "tel"
                  : f.kind === "email"
                    ? "email"
                    : "text"
            }
            inputMode={f.kind === "number" ? "decimal" : undefined}
            placeholder="Type a test answer"
            autoComplete="off"
            value={answer}
            maxLength={2000}
            onChange={(e) => setAnswer(e.target.value)}
          />
        </label>
      )}
      {message && <p role="alert">{message}</p>}
      <div className="dialog-actions">
        {Recognizer && (
          <button type="button" onClick={listen}>
            <Mic />
            {listening ? "Stop" : "Speak"}
          </button>
        )}
        {!f.required && (
          <button type="button" className="plain" onClick={() => next("")}>
            Skip
          </button>
        )}
        <button type="submit" className="cta" disabled={!answer.length || listening}>
          Continue
        </button>
      </div>
    </form>
  );
}

export function Agent({ form, close }: { form: Form; close: () => void }) {
  const [answers, setAnswers] = useState(new Map<string, Answer>());
  const [started, setStarted] = useState(false);
  const current = form.fields.find((f) => !answers.has(f.id) && visible(f, answers, form.fields));
  const skipped = form.fields.length - answers.size;
  return (
    <Dialog title="Agent demo" close={close}>
      <p>
        {form.title} · {form.language}
      </p>
      {!started ? (
        <div className="intro-demo">
          <AudioLines />
          <h3>Try the conversation</h3>
          <p>
            Boli reads the questions aloud and follows your answers. No phone call is placed. Test
            answers stay out of your results.
          </p>
          <p>
            Use sample data. Your browser may use a speech service for voice playback or microphone
            input.
          </p>
          <button type="button" className="cta" onClick={() => setStarted(true)}>
            Start demo
          </button>
        </div>
      ) : (
        <>
          {current ? (
            <Turn
              key={current.id}
              f={current}
              lang={locales[form.language]}
              next={(a) => setAnswers(new Map(answers).set(current.id, a))}
            />
          ) : (
            <>
              <h3>Demo complete</h3>
              <p>
                {answers.size} asked · {skipped} skipped by conditions
              </p>
              <ol className="review">
                {form.fields.map((f) => {
                  const a = answers.get(f.id);
                  return (
                    <li key={f.id}>
                      {f.text}
                      <strong>
                        {a === undefined
                          ? "Not asked"
                          : (Array.isArray(a) ? a.join(", ") : a) || "No answer"}
                      </strong>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
          <div className="row">
            {!!answers.size && (
              <button
                className="plain"
                type="button"
                onClick={() => setAnswers(new Map([...answers].slice(0, -1)))}
              >
                Previous question
              </button>
            )}
            <button
              type="button"
              className="plain"
              onClick={() => {
                setStarted(false);
                setAnswers(new Map());
              }}
            >
              <RotateCcw />
              Restart
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
