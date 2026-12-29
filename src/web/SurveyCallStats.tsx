// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Call, Survey } from "../shared";
import { useInterfaceLocale, useTranslation } from "./Language";
import "./survey-call-stats.css";

export function surveyCallStats(calls: Call[]) {
  const groups = new Map<string, { total: number; connected: number }>();
  for (const call of calls) {
    const group = groups.get(call.surveyId) ?? { total: 0, connected: 0 };
    group.total++;
    if (call.status === "connected") group.connected++;
    groups.set(call.surveyId, group);
  }
  return [...groups].sort((a, b) => b[1].total - a[1].total);
}

export function SurveyCallStats({
  calls,
  surveys,
  reviews,
}: {
  calls: Call[];
  surveys: Map<string, Survey>;
  reviews: Map<string, number>;
}) {
  const t = useTranslation();
  const locale = useInterfaceLocale();
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  return (
    <div className="survey-call-stats">
      <table aria-label={t("Latest 100 calls")}>
        <thead>
          <tr>
            <th scope="col">{t("Survey")}</th>
            <th scope="col">{t("Calls")}</th>
            <th scope="col">{t("Connected")}</th>
            <th scope="col">{t("Needs review")}</th>
          </tr>
        </thead>
        <tbody>
          {surveyCallStats(calls).map(([id, { total, connected }]) => {
            const survey = surveys.get(id);
            const rate = percent.format(connected / total);
            const review = reviews.get(id) ?? 0;
            return (
              <tr key={id}>
                <th scope="row">
                  <bdi>{survey?.title ?? t("Survey")}</bdi>
                  {survey?.deletedAt && <small> · {t("Trash")}</small>}
                </th>
                <td>{total}</td>
                <td>
                  <span>
                    <i aria-hidden="true">
                      <i style={{ width: `${(connected / total) * 100}%` }} />
                    </i>
                    {connected} ({rate})
                  </span>
                </td>
                <td data-review={review > 0}>{review}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
