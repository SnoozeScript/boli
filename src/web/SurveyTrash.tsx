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

import { ChevronRight, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { type Survey, surveyLanguages } from "../shared";
import { Dialog } from "./builder/Dialog";
import type { CallRequest } from "./DirectCall";
import { useTranslation } from "./Language";

function SurveyName({ survey }: { survey: Survey }) {
  const t = useTranslation();
  return (
    <div className="trash-name">
      <bdi>{survey.title}</bdi>
      <small>{surveyLanguages(survey).map(t).join(" · ")}</small>
    </div>
  );
}

export function SurveyTrash({
  surveys,
  showList,
  removing,
  close,
  request,
  onChange,
  busy,
}: {
  surveys: Survey[];
  showList: boolean;
  removing?: Survey;
  close: () => void;
  request: CallRequest;
  onChange: () => void | Promise<void>;
  busy: boolean;
}) {
  const t = useTranslation();
  const [saving, setSaving] = useState<string>();
  const [notice, setNotice] = useState<{ deleted?: string; error?: string }>();
  const [deleteError, setDeleteError] = useState<string>();
  const pending = !!saving || busy;
  function dismiss() {
    setDeleteError(undefined);
    close();
  }
  async function change(id: string, action: "delete" | "restore") {
    if (pending) return;
    setSaving(id);
    setDeleteError(undefined);
    setNotice(undefined);
    try {
      await request(`surveys/${id}/${action}`, {});
      dismiss();
      setNotice(action === "delete" ? { deleted: id } : {});
      await onChange();
    } catch (error) {
      const message =
        error instanceof Error && "status" in error
          ? error.message
          : "Could not reach Boli. Try again.";
      if (action === "delete") setDeleteError(message);
      else setNotice({ error: message });
    } finally {
      setSaving(undefined);
    }
  }
  return (
    <>
      {removing && (
        <Dialog title={t("Move to trash?")} close={dismiss} pending={pending}>
          <div className="trash-confirmation">
            <SurveyName survey={removing} />
            <p>
              {t(
                "This moves all saved languages to the trash. Responses and call history stay available.",
              )}
            </p>
            {deleteError && <p role="alert">{t(deleteError)}</p>}
            <div>
              <button type="button" className="plain" disabled={pending} onClick={dismiss}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="confirm-delete"
                disabled={pending}
                onClick={() => change(removing.id, "delete")}
              >
                <Trash2 aria-hidden="true" />
                {saving === removing.id ? t("Saving…") : t("Delete survey")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {showList && surveys.length > 0 && (
        <details className="survey-trash">
          <summary>
            <ChevronRight aria-hidden="true" />
            <Trash2 aria-hidden="true" />
            {t("Trash")} <span className="survey-total">{surveys.length}</span>
          </summary>
          {surveys.map((survey) => (
            <div className="trash-item" key={survey.id}>
              <SurveyName survey={survey} />
              <button
                type="button"
                className="plain"
                disabled={pending}
                aria-label={`${t("Restore")} ${survey.title}`}
                onClick={() => change(survey.id, "restore")}
              >
                <RotateCcw aria-hidden="true" />
                {saving === survey.id ? t("Saving…") : t("Restore")}
              </button>
            </div>
          ))}
        </details>
      )}
      {notice && (
        <div className="trash-notice">
          <span role={notice.error ? "alert" : "status"}>
            {notice.error
              ? t(notice.error)
              : notice.deleted
                ? t("Survey moved to trash.")
                : t("Survey restored.")}
          </span>
          {notice.deleted && surveys.some((s) => s.id === notice.deleted) && (
            <button
              type="button"
              className="plain"
              disabled={pending}
              onClick={() => notice.deleted && change(notice.deleted, "restore")}
            >
              {t("Undo")}
            </button>
          )}
          <button
            type="button"
            className="icon"
            aria-label={t("Close")}
            onClick={() => setNotice(undefined)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
