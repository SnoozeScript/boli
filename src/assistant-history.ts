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

import type { Screen } from "./assistant-pages";
import type { Form } from "./builder";
import {
  type AssistantTask,
  assistantModel,
  type Directory,
  type ModelProvider,
} from "./model-tasks";

export type ChatTarget = {
  profile: string | null;
  model: string;
  endpoint: string | null;
  provider: ModelProvider | "default";
  // A specific model picked from the saved connection's catalog.
  override?: true;
};

export const efforts = ["none", "minimal", "low", "medium", "high", "max", "xhigh"] as const;
export type Effort = (typeof efforts)[number];
export function thinkingLevels(target?: ChatTarget): Effort[] {
  if (!target) return [];
  const { provider, model } = target;
  if (provider === "sarvam") {
    if (
      /^deepseekv4\.1-flash-(1017|1214)$/.test(model) ||
      model === "deepseekv4-pro" ||
      model === "gemma4"
    )
      return ["none", "low", "high", "max"];
    if (model === "glm5.3" || model === "glm5.3-flash") return ["low", "high", "max"];
    if (model === "qwen38-27b") return ["none"];
    if (model === "sarvam-105b") return ["none", "low", "medium", "high"];
  }
  if (provider === "custom") {
    if (/^gpt-5\.4(-\d{4}-\d\d-\d\d)?$/.test(model))
      return ["none", "low", "medium", "high", "xhigh"];
    if (/^gpt-5\.1(-\d{4}-\d\d-\d\d)?$/.test(model)) return ["none", "low", "medium", "high"];
    if (/^gpt-5(-mini|-nano)?(-\d{4}-\d\d-\d\d)?$/.test(model))
      return ["minimal", "low", "medium", "high"];
    if (/^(o3|o3-mini|o4-mini)(-\d{4}-\d\d-\d\d)?$/.test(model)) return ["low", "medium", "high"];
  }
  return [];
}
export function defaultEffort(target?: ChatTarget): Effort | undefined {
  return target?.provider === "sarvam" && target.model === "deepseekv4.1-flash-1214"
    ? "none"
    : undefined;
}
export function effortLabel(level?: Effort) {
  if (!level) return "Default";
  if (level === "xhigh") return "Extra high";
  return level === "none" ? "Off" : level.charAt(0).toUpperCase() + level.slice(1);
}

export function chatTarget(
  directory: Directory,
  mode: AssistantTask,
  selection?: string,
  override?: string,
): ChatTarget | undefined {
  const model = selection
    ? directory.models.find((m) => m.id === selection)
    : assistantModel(directory.models, mode);
  if (model)
    return {
      profile: model.id,
      model: override ?? model.model,
      ...(override && { override: true as const }),
      endpoint: model.baseUrl,
      provider: model.provider,
    };
  const hosted = directory.defaultConnection;
  if (!selection && hosted)
    return {
      profile: null,
      model: hosted.model,
      endpoint: hosted.baseUrl,
      provider: hosted.provider,
    };
  if (!selection && directory.defaultName)
    return { profile: null, model: directory.defaultName, endpoint: null, provider: "default" };
}

export function sameTarget(a: ChatTarget | undefined, b: ChatTarget | undefined) {
  return (
    a?.profile === b?.profile &&
    a?.model === b?.model &&
    a?.override === b?.override &&
    a?.endpoint === b?.endpoint &&
    a?.provider === b?.provider
  );
}

export type ChatLocation = {
  page: Screen;
  surveyId?: string;
  title?: string;
  question?: number;
  selectedQuestionId?: string;
  pageNumber?: number;
  search?: string;
  source?: "practice" | "phone";
  campaign?: string;
};

export type Exchange = {
  effort?: Effort;
  location: ChatLocation;
  prompt: string;
  content: string;
  activity?: string[];
  choices?: string[];
  // Replaying text from answer-sharing or attachment contexts requires special care.
  restricted?: "document" | "answers";
  proposalTitle?: string;
  wordingChanges?: { question: number; before: string; after: string }[];
  draft?: Form;
};

export type ChatSummary = {
  id: string;
  title: string;
  version: number;
  mode: AssistantTask;
  selection: string | null;
  target: ChatTarget;
  updatedAt: string;
};
export type SavedChat = ChatSummary & { turns: Exchange[] };
export type ChatRef = Pick<ChatSummary, "id" | "version">;
