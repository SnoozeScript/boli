/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { type Call, type CallPause, hasCalling, type Survey, surveyLanguages } from "../../shared";
import { type CallRequest, callBlockedReason } from "../DirectCall";
import { useTranslation } from "../Language";
import "./builder.css";
import { Campaigns } from "./Campaigns";
import { Dialog } from "./Dialog";

export default function ScheduleCalls({
  surveys,
  initial,
  live,
  callPause,
  canTranslate,
  onSurvey,
  onUpdate,
  request,
  close,
}: {
  surveys: Survey[];
  initial: string;
  live: boolean;
  callPause?: CallPause;
  canTranslate?: boolean;
  onSurvey?: (survey: Survey) => void;
  request: CallRequest;
  onUpdate?: (call: Call) => void;
  close: () => void;
}) {
  const t = useTranslation();
  const [selected, select] = useState(initial || (surveys.length === 1 ? surveys[0]?.id : ""));
  const survey = surveys.find((s) => s.id === selected);
  const language = survey && surveyLanguages(survey).find(hasCalling);
  if (survey && language && !callBlockedReason(survey)) {
    return (
      <Campaigns
        key={survey.id}
        id={survey.id}
        title={survey.title}
        language={language}
        survey={survey}
        live={live}
        callPause={callPause}
        canTranslate={canTranslate}
        onSurvey={onSurvey}
        onUpdate={onUpdate}
        close={close}
        request={request}
      />
    );
  }

  return (
    <Dialog guide="choose" title={t("Choose a survey")} close={close}>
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
