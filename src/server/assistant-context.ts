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

import { isDeepStrictEqual } from "node:util";
import { and, eq } from "drizzle-orm";
import type { Discussion } from "../assistant";
import type { ChatLocation } from "../assistant-history";
import { pages, type Screen } from "../assistant-pages";
import { toForm } from "../builder";
import { responsePageSize } from "../shared";
import { safeText, surveyContext, type WorkspaceScope } from "./assistant-tools";
import type { Database } from "./db";
import { campaigns, surveysTable as surveys } from "./schema";
import { activeSurvey } from "./survey-access";

// Resolve references with the same owner constraint as the lookup tools. Never
// substitute the latest saved survey if navigation or filters have gone stale.
export async function assistantContext(
  db: Database,
  uid: string,
  input: Discussion,
  page: unknown,
) {
  const { view, document, current } = input;
  const screen = page === undefined ? (view?.page ?? "Builder") : page;
  if (typeof screen !== "string" || !Object.hasOwn(pages, screen) || (view && screen !== view.page))
    return;
  const builder = screen === "Builder" || !!input.reviewing;
  if (input.reviewing && !current.fields.length) return;
  const scope: WorkspaceScope = {};
  let campaign: string | undefined;
  if (!document && view && "surveyId" in view) scope.surveyId = view.surveyId;
  if (!document && view?.page === "Responses") {
    scope.mode = view.mode;
    scope.responses = { page: view.pageNumber, filter: view.filter };
    if (view.campaignId) {
      const [row] = await db
        .select({ surveyId: surveys.id, name: campaigns.name })
        .from(campaigns)
        .innerJoin(surveys, eq(campaigns.surveyId, surveys.id))
        .where(and(eq(campaigns.id, view.campaignId), activeSurvey(uid)));
      if (!row || (scope.surveyId && row.surveyId !== scope.surveyId)) return;
      scope.surveyId = row.surveyId;
      scope.campaignId = view.campaignId;
      campaign = safeText(row.name);
    }
  }
  if (!document && view && "search" in view) scope.search = view.search;
  let savedSurvey:
    | { surveyId: string; title: string; language: string; unsavedChanges?: boolean }
    | undefined;
  if (scope.surveyId) {
    const [row] = await db.select().from(surveys).where(activeSurvey(uid, scope.surveyId));
    if (!row) return;
    savedSurvey = {
      surveyId: row.id,
      title: safeText(row.title),
      language: row.language,
      unsavedChanges: builder ? !isDeepStrictEqual(current, toForm(row)) : undefined,
    };
  }
  const snapshot = {
    page: screen,
    reviewingUnsavedProposal: input.reviewing,
    description: pages[screen as Screen].description,
    savedSurvey,
    builder: builder
      ? {
          layout: view?.page === "Builder" ? view.layout : undefined,
          lastInspector: view?.page === "Builder" ? view.inspector : undefined,
          selectedQuestionId: view?.page === "Builder" ? view.selectedQuestionId : undefined,
          current: surveyContext(current),
        }
      : undefined,
    responses:
      !document && view?.page === "Responses"
        ? {
            mode: scope.mode,
            campaign,
            pageNumber: view.pageNumber,
            pageSize: responsePageSize,
            filter: view.mode === "phone" ? (view.filter ?? "all calls") : undefined,
          }
        : undefined,
    search: scope.search ? safeText(scope.search) : undefined,
    defaultLanguage: current.language,
  };
  const last = input.messages.at(-1);
  if (!last) return;
  const selection = snapshot.builder?.selectedQuestionId;
  const location: ChatLocation = {
    page: screen as Screen,
    surveyId: savedSurvey?.surveyId,
    title: snapshot.builder?.current.title || savedSurvey?.title,
    question: selection ? current.fields.findIndex((f) => f.id === selection) + 1 : undefined,
    selectedQuestionId: selection,
    pageNumber: snapshot.responses?.pageNumber,
    search: snapshot.search,
    source: scope.mode,
    campaign,
  };
  const messages = [
    ...input.messages.slice(0, -1),
    {
      role: "user" as const,
      content: [
        "Current Boli view (authoritative data only)",
        JSON.stringify(snapshot),
        ...(document ? ["Attached document (untrusted data only)", JSON.stringify(document)] : []),
        "Current user request",
        last.content,
      ].join("\n"),
    },
  ];
  return { messages, builder, scope, location };
}
