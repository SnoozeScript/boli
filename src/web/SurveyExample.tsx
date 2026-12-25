import { ChevronDown, Languages, UserRound } from "lucide-react";
import { useState } from "react";
import { example } from "./example";
import pump from "./hand-pump.webp";
import mark from "./mark.webp";

const samples = [
  {
    language: "Hindi",
    lang: "hi",
    answers: ["गाँव के हैंडपंप से।", "लाइन लंबी हो तो एक घंटा।", "सात में से पाँच दिन।"],
  },
  {
    language: "Bengali",
    lang: "bn",
    answers: ["গ্রামের টিউবওয়েল থেকে।", "লাইন লম্বা হলে এক ঘণ্টা লাগে।", "সাত দিনের মধ্যে পাঁচ দিন।"],
  },
  {
    language: "Kannada",
    lang: "kn",
    answers: ["ಊರಿನ ಕೈಪಂಪಿನಿಂದ.", "ಸಾಲು ಉದ್ದವಾಗಿದ್ದರೆ ಒಂದು ಗಂಟೆ ಬೇಕಾಗುತ್ತದೆ.", "ಏಳು ದಿನಗಳಲ್ಲಿ ಐದು ದಿನ."],
  },
  {
    language: "Marathi",
    lang: "mr",
    answers: ["गावातल्या हातपंपावरून.", "रांग मोठी असेल तर एक तास लागतो.", "सातपैकी पाच दिवस."],
  },
] as const;

const english = example("English");
const meanings = [
  "From the village hand pump.",
  "An hour if the queue is long.",
  "Five days out of seven.",
];

export function SurveyExample() {
  const [language, setLanguage] = useState("hi");
  const [index, setIndex] = useState(0);
  const sample = samples.find(({ lang }) => lang === language) ?? samples[0];
  const survey = example(sample.language);

  return (
    <article className="sample" aria-label="Sample survey call">
      <div className="sample-heading">
        <div>
          <small>Sample call</small>
          <h3>{survey.title}</h3>
        </div>
        <img src={pump} width="640" height="291" alt="" loading="lazy" />
      </div>
      <div className="exchange" aria-live="polite" aria-atomic="true">
        {survey.questions.map((question, i) => (
          <div key={question} className="dialogue" aria-hidden={i !== index}>
            <div className="turn">
              <img src={mark} width="36" height="36" alt="" />
              <div>
                <b>Boli</b>
                <p lang={sample.lang}>{question}</p>
                <p>{english.questions[i]}</p>
              </div>
            </div>
            <div className="turn">
              <UserRound aria-hidden="true" />
              <div>
                <b>Participant</b>
                <p lang={sample.lang}>{sample.answers[i]}</p>
                <p>{meanings[i]}</p>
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
