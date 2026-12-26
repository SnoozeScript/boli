import { ChevronDown, Languages, UserRound } from "lucide-react";
import { useState } from "react";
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

export function SurveyExample() {
  const [language, setLanguage] = useState("hi");
  const [index, setIndex] = useState(2);
  const sample = samples.find(({ lang }) => lang === language) ?? samples[0];
  const survey = example(sample.language);

  return (
    <article className="sample" aria-label="Sample survey call">
      <div className="sample-heading">
        <div>
          <small>Sample call</small>
          <h3>{survey.title}</h3>
        </div>
        <img src={workshop} width="640" height="291" alt="" loading="lazy" />
      </div>
      <div className="exchange" aria-live="polite" aria-atomic="true">
        {sample.answers.map(([answer, meaning], i) => (
          <div key={english.questions[i]} className="dialogue" aria-hidden={i !== index}>
            <div className="turn">
              <img src={mark} width="36" height="36" alt="" />
              <div>
                <b>Boli</b>
                <p lang={sample.lang}>{survey.questions[i]}</p>
                <p>{english.questions[i]}</p>
              </div>
            </div>
            <div className="turn">
              <UserRound aria-hidden="true" />
              <div>
                <b>{sample.participant}</b>
                <p lang={sample.lang}>{answer}</p>
                <p>{meaning}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="sample-controls">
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
        <fieldset aria-label="Survey questions">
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
      </div>
    </article>
  );
}
