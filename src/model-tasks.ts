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

export const assistantTasks = ["auto", "chat", "draft"] as const;
export const textTasks = [...assistantTasks, "report", "turn"] as const;
export type AssistantTask = (typeof assistantTasks)[number];
export type TextTask = (typeof textTasks)[number];
export const voiceOptions = {
  translate: ["auto", "sarvam-translate:v1"],
  speak: ["bulbul:v4-flash", "bulbul:v4-pro"],
  audio: ["bulbul:v4-pro", "bulbul:v4-flash"],
} as const;
export type VoiceTask = keyof typeof voiceOptions;
export type TaskModels = Partial<Record<"assistant" | TextTask | VoiceTask, string>>;
export const modelProviders = ["sarvam", "custom", "anthropic"] as const;
export type ModelProvider = (typeof modelProviders)[number];
export type ModelProfile = {
  id: string;
  provider: ModelProvider;
  name: string;
  baseUrl: string;
  model: string;
  active: boolean;
  speech: boolean;
  tasks?: TaskModels;
};
export type ModelCatalog = {
  models: string[];
  provisioned?: string[];
  other?: { id: string; label: string }[];
};

export type Directory = {
  models: ModelProfile[];
  available: boolean;
  defaultName?: string;
  defaultConnection?: Pick<ModelProfile, "provider" | "model" | "baseUrl">;
  speechDefault: boolean;
};

export function assignedModel(models: ModelProfile[], task: TextTask) {
  const profile = models.find((item) => item.tasks?.[task]);
  const model = profile?.tasks?.[task];
  return profile && model ? { ...profile, model } : undefined;
}
export function assistantDefault(models: ModelProfile[]) {
  const active = models.find((item) => item.active);
  const model = active?.tasks?.assistant;
  return active && model ? { ...active, model } : active;
}
export function assistantModel(models: ModelProfile[], task: AssistantTask) {
  return assignedModel(models, task) ?? assistantDefault(models);
}

export type ModelSelection = { id: string; model: string };
export type ModelSettings = {
  active: string | null;
  // Only set when the assistant uses a different model on the same connection.
  activeModel?: string;
  speech: string | null;
  tasks: Partial<Record<TextTask, ModelSelection>>;
  voice: Record<VoiceTask, string>;
};
export function modelSettings(models: ModelProfile[]): ModelSettings {
  const active = models.find((item) => item.active);
  const speech = models.find((item) => item.speech);
  const tasks: ModelSettings["tasks"] = {};
  for (const task of textTasks) {
    const choice = assignedModel(models, task);
    if (choice) tasks[task] = { id: choice.id, model: choice.model };
  }
  return {
    active: active?.id ?? null,
    ...(active?.tasks?.assistant &&
      active.tasks.assistant !== active.model && {
        activeModel: active.tasks.assistant,
      }),
    speech: speech?.id ?? null,
    tasks,
    voice: {
      speak: speech?.tasks?.speak ?? voiceOptions.speak[0],
      audio: speech?.tasks?.audio ?? voiceOptions.audio[0],
      translate: speech?.tasks?.translate ?? voiceOptions.translate[0],
    },
  };
}
