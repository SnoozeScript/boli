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

import type { Field, Form } from "./builder";
import type { ModelProvider } from "./model-tasks";
export const responseFilters = ["review", "confirmed", "validated", "unanswered"] as const;
export type ResponseFilter = (typeof responseFilters)[number];
export const responsePageSize = 25;

export const bulbulLanguages = [
  "English",
  "Hindi",
  "Tamil",
  "Telugu",
  "Bengali",
  "Marathi",
  "Gujarati",
  "Kannada",
  "Malayalam",
  "Punjabi",
  "Odia",
] as const;
export const callingLanguages = bulbulLanguages;
export type CallingLanguage = (typeof callingLanguages)[number];
export const templateLanguages = [...bulbulLanguages, "Assamese"] as const;
export const languages = [
  ...templateLanguages,
  "Bodo",
  "Dogri",
  "Konkani",
  "Kashmiri",
  "Maithili",
  "Manipuri",
  "Nepali",
  "Sanskrit",
  "Santali",
  "Sindhi",
  "Urdu",
] as const;
export type Language = (typeof languages)[number];
export function hasCalling(language: Language): language is CallingLanguage {
  return callingLanguages.some((l) => l === language);
}
export function hasVoice(language: Language): language is (typeof bulbulLanguages)[number] {
  return bulbulLanguages.some((l) => l === language);
}
export type Draft = {
  title: string;
  language: (typeof languages)[number];
  questions: string[];
  fields?: Field[] | null;
};
export const speechLocales: Record<Draft["language"], string> = {
  English: "en-IN",
  Hindi: "hi-IN",
  Tamil: "ta-IN",
  Telugu: "te-IN",
  Bengali: "bn-IN",
  Marathi: "mr-IN",
  Gujarati: "gu-IN",
  Kannada: "kn-IN",
  Malayalam: "ml-IN",
  Punjabi: "pa-IN",
  Odia: "or-IN",
  Assamese: "as-IN",
  Bodo: "brx-IN",
  Dogri: "doi-IN",
  Konkani: "kok-IN",
  Kashmiri: "ks-IN",
  Maithili: "mai-IN",
  Manipuri: "mni-IN",
  Nepali: "ne-IN",
  Sanskrit: "sa-IN",
  Santali: "sat-IN",
  Sindhi: "sd-IN",
  Urdu: "ur-IN",
};
export type Survey = Draft & { id: string; translations?: Form[]; deletedAt?: string | null };

export function surveyVersion(
  survey: Survey | undefined,
  language?: Language | null,
): Survey | undefined {
  if (!survey || !language || language === survey.language) return survey;
  const version = survey.translations?.find((item) => item.language === language);
  if (version)
    return {
      id: survey.id,
      deletedAt: survey.deletedAt,
      ...version,
      questions: version.fields.map((field) => field.text),
    };
}

export function surveyLanguages(survey: Survey) {
  return [survey.language, ...(survey.translations ?? []).map((version) => version.language)];
}

export type CallDetails = {
  messages: {
    role: "assistant" | "agent" | "user";
    content: string;
    language_name?: string | null;
  }[];
  language?: string | null;
  endedBy?: string | null;
  agentDelay?: number | null;
  callerDelay?: number | null;
  version: number;
  answers: (string | null)[];
};
export type Call = {
  attempts?: { id: string; at: string; status: string }[];
  retryAt?: string | null;
  queued?: boolean;
  canRetry?: boolean;
  capturedCount?: number | null;
  confirmedAt?: string | null;
  finishedAt?: string | null;
  mediaError?: string | null;
  mediaComplete?: boolean;
  mediaAvailable?: boolean;
  mediaSaved?: boolean;
  id: string;
  surveyId: string;
  surveyLanguage?: Language | null;
  campaignId?: string | null;
  mode: "practice" | "phone";
  status: string;
  quality?: string | null;
  participation?: string | null;
  spokenLanguage?: string | null;
  agentVersion?: number | null;
  completion?: string | null;
  userSpeech?: boolean | null;
  durationSeconds?: number | null;
  reconciledAt?: string | null;
  reason?: string | null;
  answers: (string | null)[] | null;
  createdAt: string;
};
export type AnalysisModel = { id: string; model: string; host: string };
export type CallPause = "account" | "deployment" | "managed";
export type Workspace = {
  analysis?: { report?: AnalysisModel; turn?: AnalysisModel };
  surveys: Survey[];
  deletedSurveys?: Survey[];
  calls: Call[];
  live: boolean;
  callPause?: CallPause;
  liveAgent?: { phone: string; version: number; binding: string; turnTools?: boolean };
  assistant?: "Sarvam" | "OpenAI";
  draftDefault?: string;
  draftModel?: {
    id: string;
    name: string;
    baseUrl: string;
    provider: ModelProvider;
    model: string;
  };
};
