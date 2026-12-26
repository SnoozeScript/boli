import { ChevronDown, Languages, UserRound } from "lucide-react";
import { useState } from "react";
import { example } from "./example";
import mark from "./mark.webp";
import workshop from "./workshop.webp";

const samples = [
  {
    language: "Hindi",
    lang: "hi",
    answers: ["नहीं।", "गाँव में दोपहर को क्लास हो तो आ सकती हूँ।", "अपने अचार का सही दाम तय करना।"],
  },
  {
    language: "Bengali",
    lang: "bn",
    answers: ["না।", "গ্রামে দুপুরে ক্লাস হলে আসতে পারব।", "আমার বানানো আচারের দাম কীভাবে ঠিক করতে হয়।"],
  },
  {
    language: "Kannada",
    lang: "kn",
    answers: [
      "ಇಲ್ಲ.",
      "ನಮ್ಮ ಹಳ್ಳಿಯಲ್ಲಿ ಮಧ್ಯಾಹ್ನ ತರಗತಿ ನಡೆದರೆ ಬರಬಹುದು.",
      "ನಾನು ಮಾಡುವ ಉಪ್ಪಿನಕಾಯಿಗೆ ಸರಿಯಾದ ಬೆಲೆ ನಿಗದಿ ಮಾಡುವುದನ್ನು.",
    ],
  },
  {
    language: "Marathi",
    lang: "mr",
    answers: [
      "नाही.",
      "गावात दुपारी वर्ग असेल तर मला येता येईल.",
      "मी बनवलेल्या लोणच्याची योग्य किंमत कशी ठरवायची ते.",
    ],
  },
] as const;

const english = example("English");
const meanings = [
  "No.",
  "I could come to an afternoon class in the village.",
  "How to set the right price for my pickles.",
];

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
