import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  ClipboardList,
  Languages,
  ListChecks,
  PhoneCall,
} from "lucide-react";
import { useRef, useState } from "react";
import { example } from "./example";
import mark from "./mark.webp";
import workshop from "./workshop.webp";

const samples = [
  {
    language: "Hindi",
    lang: "hi",
    participant: "Farmer",
    answers: [
      ["हाँ।", "Yes."],
      ["मौसम का हाल जानने के लिए।", "To check the weather."],
      ["घर से ही मंडी के भाव पता करना।", "How to check crop prices from home."],
    ],
  },
  {
    language: "Bengali",
    lang: "bn",
    participant: "Student",
    answers: [
      ["হ্যাঁ।", "Yes."],
      ["ক্লাসের নোট পড়তে।", "To read my class notes."],
      ["অনলাইনে কীভাবে বৃত্তির জন্য আবেদন করতে হয়।", "How to apply for a scholarship online."],
    ],
  },
  {
    language: "Kannada",
    lang: "kn",
    participant: "Worker",
    answers: [
      ["ಹೌದು.", "Yes."],
      ["ಕೆಲಸ ಹುಡುಕಲು.", "To look for work."],
      ["ಫೋನಿನಲ್ಲಿ ವೈದ್ಯರ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಹೇಗೆ ಪಡೆಯುವುದು.", "How to book a doctor’s appointment by phone."],
    ],
  },
  {
    language: "Marathi",
    lang: "mr",
    participant: "Shopkeeper",
    answers: [
      ["हो.", "Yes."],
      ["ग्राहकांच्या ऑर्डर घेण्यासाठी.", "To take orders from customers."],
      ["ग्राहकांना डिजिटल पावती कशी पाठवायची ते.", "How to send customers a digital receipt."],
    ],
  },
] as const;

const english = example("English");

const steps = [
  {
    id: "write",
    icon: ClipboardList,
    label: "Write",
    title: "Write your questions",
    description: "Choose a language and decide which answers should lead to a follow-up.",
  },
  {
    id: "call",
    icon: PhoneCall,
    label: "Call",
    title: "Boli makes the call",
    description: "People who opt in answer in their own words, one question at a time.",
  },
  {
    id: "review",
    icon: ListChecks,
    label: "Review",
    title: "Review the answers",
    description: "Read each reply alongside its question or compare answers across calls.",
  },
] as const;

type Step = (typeof steps)[number]["id"];
type Sample = (typeof samples)[number];

function Conversation({
  sample,
  questions,
  index,
}: {
  sample: Sample;
  questions: string[];
  index: number;
}) {
  return (
    <div className="exchange" aria-live="polite" aria-atomic="true">
      {sample.answers.map(([answer, meaning], i) => (
        <div key={english.questions[i]} className="dialogue" aria-hidden={i !== index}>
          <div className="speech">
            <b>
              <img src={mark} width="24" height="24" alt="" /> Boli
            </b>
            <p lang={sample.lang}>{questions[i]}</p>
            <p>{english.questions[i]}</p>
          </div>
          <div className="speech reply">
            <b>{sample.participant}</b>
            <p lang={sample.lang}>{answer}</p>
            <p>{meaning}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function SurveyList({
  sample,
  questions,
  review,
}: {
  sample: Sample;
  questions: string[];
  review: boolean;
}) {
  return (
    <ol className="sample-list">
      {sample.answers.map(([, meaning], i) => (
        <li key={english.questions[i]}>
          <span aria-hidden="true">{review ? <Check /> : i + 1}</span>
          <div>
            {review ? (
              <>
                <p>{english.questions[i]}</p>
                <b>{meaning}</b>
              </>
            ) : (
              <>
                {i === 1 && <small>If they answer yes</small>}
                <b lang={sample.lang}>{questions[i]}</b>
                <p>{english.questions[i]}</p>
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function SurveyExample() {
  const [step, setStep] = useState<Step>("call");
  const [language, setLanguage] = useState("hi");
  const [index, setIndex] = useState(2);
  const callStep = useRef<HTMLButtonElement>(null);
  const sample = samples.find(({ lang }) => lang === language) ?? samples[0];
  const survey = example(sample.language);
  const caption = {
    write: "Sample survey",
    call: "Sample call",
    review: `${sample.participant}’s answers`,
  }[step];

  return (
    <section className="walkthrough" aria-labelledby="how-it-works">
      <div>
        <h2 id="how-it-works">
          How <em>Boli</em> works
        </h2>
        <ol className="steps">
          {steps.map(({ id, icon: Icon, title, label, description }) => (
            <li key={id}>
              <button
                type="button"
                ref={id === "call" ? callStep : undefined}
                aria-controls="survey-example"
                aria-current={step === id ? "step" : undefined}
                aria-describedby={`step-${id}`}
                onClick={() => setStep(id)}
              >
                <span className="step-icon">
                  <Icon aria-hidden="true" />
                </span>
                <span className="step-title">
                  {title}
                  <ArrowRight aria-hidden="true" />
                </span>
                <span className="step-short">{label}</span>
              </button>
              <p id={`step-${id}`}>{description}</p>
            </li>
          ))}
        </ol>
      </div>

      <article className="sample" id="survey-example" aria-label={caption}>
        <div className="sample-heading">
          <div>
            <small>
              {step === "call" && <AudioLines aria-hidden="true" />}
              {caption}
            </small>
            <h3>{survey.title}</h3>
          </div>
          <label>
            <Languages aria-hidden="true" />
            <select
              aria-label="Sample call language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {samples.map(({ lang, language }) => (
                <option key={lang} value={lang}>
                  {language}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        </div>

        {step === "call" ? (
          <>
            <Conversation sample={sample} questions={survey.questions} index={index} />
            <div className="respondent" data-language={sample.lang} aria-hidden="true" />
            <fieldset className="sample-controls" aria-label="Survey questions">
              <span>Question</span>
              {english.questions.map((question, i) => (
                <button
                  key={question}
                  type="button"
                  aria-label={`Question ${i + 1}`}
                  aria-pressed={i === index}
                  onClick={() => setIndex(i)}
                >
                  {i + 1}
                </button>
              ))}
            </fieldset>
          </>
        ) : (
          <>
            <SurveyList sample={sample} questions={survey.questions} review={step === "review"} />
            <img
              className="workshop"
              src={workshop}
              width="640"
              height="291"
              alt=""
              loading="lazy"
            />
            <button
              className="sample-return"
              type="button"
              onClick={() => {
                setStep("call");
                callStep.current?.focus({ preventScroll: true });
              }}
            >
              View sample call <ArrowRight aria-hidden="true" />
            </button>
          </>
        )}
      </article>
    </section>
  );
}
