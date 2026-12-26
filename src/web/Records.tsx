import { ChevronDown, ListFilter } from "lucide-react";
import type { ReactNode } from "react";
import type { Survey } from "../shared";
import { Dropdown } from "./Dropdown";
import { useTranslation } from "./Language";

export function SurveyFilter({
  surveys,
  value,
  onChange,
}: {
  surveys: Survey[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useTranslation();
  return (
    <label className="survey-filter">
      <ListFilter aria-hidden="true" />
      <Dropdown
        aria-label={t("Filter by survey")}
        value={value}
        onValueChange={(selectedValue) => onChange(selectedValue)}
        options={[
          { value: "", label: t("All surveys") },
          ...surveys.map((survey) => ({
            value: survey.id,
            label: `${survey.title} · ${t(survey.language)}`,
          })),
        ]}
      />
      <ChevronDown aria-hidden="true" />
    </label>
  );
}

export function Records({ calls = false, children }: { calls?: boolean; children: ReactNode }) {
  const t = useTranslation();
  return (
    <div className="records">
      <div className="record-columns" aria-hidden="true">
        <span>{t("Survey")}</span>
        <span>{calls ? t("Call status") : t("Saved answers")}</span>
        <span>{t("Date and time")}</span>
      </div>
      {children}
    </div>
  );
}

export function surveyAnswers(survey: Survey, answers: (string | null)[]) {
  return survey.questions.flatMap((text, i) => {
    const field = survey.fields?.[i];
    if (field?.participation || field?.kind === "hidden" || field?.kind === "note") return [];
    return [
      {
        text,
        number: i + 1,
        value: answers[i],
        fixed: field?.kind === "yesno" || field?.kind === "acknowledge",
        derived: field?.kind === "calculate",
      },
    ];
  });
}

export function AnswerList({ questions }: { questions: ReturnType<typeof surveyAnswers> }) {
  const t = useTranslation();
  return (
    <dl>
      {questions.map(({ text, number, value, fixed, derived }) => (
        <div key={number}>
          <dt>
            Q{number} · <bdi>{text}</bdi>
            {derived ? t(" (calculated)") : ""}
          </dt>
          <dd dir="auto">
            {(fixed && value ? t(value) : value) || <small>{t("No answer recorded")}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
