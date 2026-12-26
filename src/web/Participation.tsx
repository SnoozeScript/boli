import { canAskParticipation } from "../builder";
import type { Draft } from "../shared";
import { useTranslation } from "./Language";

export function Participation({
  survey,
  value,
  onChange,
}: {
  survey: Draft;
  value?: string;
  onChange: (id?: string) => void;
}) {
  const t = useTranslation();

  const first = survey.fields?.[0];
  if (!first || first.participation || !canAskParticipation(first)) return null;
  return (
    <label className="participation-choice">
      <input
        type="checkbox"
        checked={value === first.id}
        onChange={(e) => onChange(e.currentTarget.checked ? first.id : undefined)}
      />
      {t("Use Q1 for participation instead of asking twice")}
    </label>
  );
}
