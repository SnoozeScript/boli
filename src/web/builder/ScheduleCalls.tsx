import { ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Survey } from "../../shared";
import { type CallRequest, callBlockedReason } from "../DirectCall";
import { useTranslation } from "../Language";
import "./builder.css";
import { Campaigns } from "./Campaigns";
import { Dialog } from "./Dialog";

export default function ScheduleCalls({
  surveys,
  initial,
  live,
  canTranslate,
  onCopy,
  request,
  close,
}: {
  surveys: Survey[];
  initial: string;
  live: boolean;
  canTranslate?: boolean;
  onCopy?: (survey: Survey) => void;
  request: CallRequest;
  close: () => void;
}) {
  const t = useTranslation();
  const [selected, select] = useState(initial || (surveys.length === 1 ? surveys[0]?.id : ""));
  const survey = surveys.find((s) => s.id === selected);
  if (survey && !callBlockedReason(survey)) {
    return (
      <Campaigns
        key={survey.id}
        id={survey.id}
        title={survey.title}
        language={survey.language}
        survey={survey}
        live={live}
        canTranslate={canTranslate}
        onCopy={onCopy}
        close={close}
        request={request}
      />
    );
  }

  return (
    <Dialog title={t("Choose a survey")} close={close}>
      <div className="campaign-surveys">
        {surveys.map((item) => {
          const reason = callBlockedReason(item);
          return (
            <button
              key={item.id}
              type="button"
              className="plain"
              disabled={!!reason}
              onClick={() => select(item.id)}
            >
              <span>
                <bdi>{item.title}</bdi>
                <small>
                  {t(item.language)}
                  {reason && ` · ${t(reason)}`}
                </small>
              </span>
              {!reason && <ChevronRight aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
