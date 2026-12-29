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

import { RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { type Survey, surveyLanguages } from "../shared";
import { Dialog } from "./builder/Dialog";
import type { CallRequest } from "./DirectCall";
import { useInterfaceLocale, useTranslation } from "./Language";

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
  const locale = useInterfaceLocale();
  const [saving, setSaving] = useState<string>();
  const [purging, setPurging] = useState<Survey>();
  const selected = purging ?? removing;
  const [notice, setNotice] = useState<{ deleted?: string; error?: string; purged?: boolean }>();
  const [deleteError, setDeleteError] = useState<string>();
  const pending = !!saving || busy;
  function dismiss() {
    setDeleteError(undefined);
    setPurging(undefined);
    close();
  }
  async function change(id: string, action: "delete" | "restore" | "purge") {
    if (pending) return;
    setSaving(id);
    setDeleteError(undefined);
    setNotice(undefined);
    try {
      await request(
        `surveys/${id}/${action}`,
        action === "purge" ? { deletedAt: purging?.deletedAt } : {},
      );
      dismiss();
      setNotice(action === "delete" ? { deleted: id } : { purged: action === "purge" });
      await onChange();
    } catch (error) {
      const message =
        error instanceof Error && "status" in error
          ? error.message
          : "Could not reach Boli. Try again.";
      if (action !== "restore") setDeleteError(message);
      else setNotice({ error: message });
    } finally {
      setSaving(undefined);
    }
  }
  return (
    <>
      {selected && (
        <Dialog
          title={purging ? t("Delete permanently") : t("Move to trash?")}
          close={dismiss}
          pending={pending}
        >
          <div className="trash-confirmation">
            <SurveyName survey={selected} />
            {purging ? (
              <>
                <p>
                  {t(
                    "This survey and the following data will be permanently deleted. You cannot undo this.",
                  )}
                </p>
                <ul>
                  {[
                    "Languages",
                    "Responses",
                    "Test runs",
                    "Call history",
                    "Audio",
                    "Campaigns",
                  ].map((label) => (
                    <li key={label}>{t(label)}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>
                {t(
                  "This moves all saved languages to the trash. Responses and call history stay available.",
                )}
              </p>
            )}
            {deleteError && <p role="alert">{t(deleteError)}</p>}
            <div>
              <button type="button" className="plain" disabled={pending} onClick={dismiss}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="confirm-delete"
                disabled={pending}
                onClick={() => change(selected.id, purging ? "purge" : "delete")}
              >
                <Trash2 aria-hidden="true" />
                {saving === selected.id
                  ? t("Saving…")
                  : purging
                    ? t("Delete permanently")
                    : t("Delete survey")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {showList && (
        <section className="survey-trash">
          <h2 id="trash-title">
            {t("Trash")} <span className="survey-total">{surveys.length}</span>
          </h2>
          {!surveys.length ? (
            <div className="trash-empty">
              <Trash2 aria-hidden="true" />
              <p>{t("Trash is empty.")}</p>
              <a className="return-link" href="#surveys">
                {t("View all surveys")}
              </a>
            </div>
          ) : (
            <div className="trash-list">
              <table aria-labelledby="trash-title">
                <thead>
                  <tr>
                    <th scope="col">{t("Survey")}</th>
                    <th scope="col">{t("Date and time")}</th>
                    <th scope="col">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {surveys.map((survey) => (
                    <tr className="trash-item" key={survey.id}>
                      <th scope="row">
                        <SurveyName survey={survey} />
                      </th>
                      <td>
                        {survey.deletedAt && (
                          <time dateTime={survey.deletedAt}>
                            {new Date(survey.deletedAt).toLocaleString(locale, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </time>
                        )}
                      </td>
                      <td>
                        <div className="trash-actions">
                          <button
                            type="button"
                            className="restore-survey"
                            disabled={pending}
                            aria-label={`${t("Restore")} ${survey.title}`}
                            onClick={() => change(survey.id, "restore")}
                          >
                            <RotateCcw aria-hidden="true" />
                            {saving === survey.id && !purging ? t("Saving…") : t("Restore")}
                          </button>
                          <button
                            type="button"
                            className="purge-survey"
                            disabled={pending}
                            aria-haspopup="dialog"
                            aria-label={`${t("Delete permanently")} ${survey.title}`}
                            onClick={() => {
                              setNotice(undefined);
                              setPurging(survey);
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                            {t("Delete permanently")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {notice && (
        <div className="trash-notice">
          <span role={notice.error ? "alert" : "status"}>
            {notice.error
              ? t(notice.error)
              : notice.deleted
                ? t("Survey moved to trash.")
                : notice.purged
                  ? t("Survey permanently deleted.")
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
