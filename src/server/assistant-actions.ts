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
import { jsonSchema, type ToolSet, tool, zodSchema } from "ai";
import { z } from "zod";
import type { AssistantProposal, Discussion } from "../assistant";
import { proposedField, validatedProposal } from "../assistant-schema";
import { type Form, field, formSchema, mapRules, multiValue, toForm } from "../builder";
import { surveyWarnings } from "../survey-audit";
import { requestedSurveyLanguage, wordingError } from "../survey-language";
import { examples, inspectSurvey, testSurvey } from "./assistant-inspect";
import { type WorkspaceScope, workspaceTools } from "./assistant-tools";
import type { Database } from "./db";
import { surveysTable } from "./schema";
import { activeSurvey } from "./survey-access";

// Zod applies defaults even inside .partial(). Strip them before making the
// properties optional, so a wording edit never clears rules or answer options.
const patchShape = Object.fromEntries(
  Object.entries(proposedField.shape).map(([name, schema]) => {
    if (schema instanceof z.ZodDefault || schema instanceof z.ZodOptional)
      return [name, schema.unwrap().nullish()];
    return [name, schema.optional()];
  }),
) as Record<keyof typeof proposedField.shape, z.ZodType>;
const patch = z.strictObject({ ...patchShape, id: field.shape.id });
const option = field.shape.options.unwrap().element;
const edit = z.strictObject({
  surveyId: z.union([z.literal("current"), z.uuid()]),
  title: formSchema.shape.title.optional(),
  fields: z.array(patch).max(10).optional(),
  remove: z.array(field.shape.id).max(10).optional(),
  order: z.array(field.shape.id).min(1).max(10).optional(),
  insertAfter: z
    .union([z.literal("@start"), field.shape.id])
    .optional()
    .describe(
      "Insert all new fields in given order after this existing ID, or @start. Keeps explicit jumps. Do not combine with order.",
    ),
  renameOptions: z
    .array(z.strictObject({ id: field.shape.id, from: option, to: option }))
    .min(1)
    .max(10)
    .optional()
    .describe(
      "Rename existing choice labels and update dependent defaults and conditions together.",
    ),
});
export const draftChanges = edit.omit({ surveyId: true });

// Describe operators once per tool, avoid JSON Schema references and still
// validate the complete nested structure with Zod.
function toolInput<T>(schema: z.ZodType<T>) {
  const ruleList = {
    type: "array",
    items: {
      type: "object",
      description: "Same operators and values as field.rules.",
      properties: {
        source: { type: "string" },
        op: { type: "string" },
        value: { type: "string" },
        upper: { type: "string" },
        reference: { type: "string" },
        values: { type: "array", items: { type: "string" } },
      },
      required: ["source", "op"] as string[],
    },
  } as const;
  const wire = z.toJSONSchema(schema, {
    target: "draft-7",
    io: "input",
    override({ jsonSchema: node }) {
      const properties = node.properties;
      if (properties?.rules && !properties.id) properties.rules = ruleList;
      if (properties?.checks)
        properties.checks =
          typeof properties.checks === "object" && properties.checks.anyOf
            ? { anyOf: [ruleList, { type: "null" }] }
            : ruleList;
    },
  });
  return jsonSchema<T>(wire, { validate: zodSchema(schema).validate });
}
const continueEditing = z
  .boolean()
  .optional()
  .describe("True keeps a private working draft for more tool calls. Finish with finishSurvey.");
const createOnly = toolInput<z.infer<typeof validatedProposal> & { continueEditing?: boolean }>(
  validatedProposal,
);
const createInput = toolInput(z.strictObject({ ...validatedProposal.shape, continueEditing }));
const editInput = toolInput(edit.extend({ continueEditing }));

function validate(
  source: unknown,
): { draft: Form; error?: never } | { error: string; draft?: never } {
  const parsed = validatedProposal.safeParse(source);
  if (parsed.success) return { draft: parsed.data };
  return {
    error: parsed.error.issues
      .slice(0, 3)
      .map((e) => [e.path.join("."), e.message].join(" "))
      .join(". "),
  };
}

// Merge only the requested properties. Deleting, reordering and changing links
// are validated together, so intermediate broken references are never applied.
export function editDraft(source: Form, input: unknown) {
  const parsed = edit.safeParse(input);
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the survey changes." };
  const changes = parsed.data;
  if (JSON.stringify(changes).includes("[redacted]"))
    return { error: "Omit redacted properties from patches to keep their original values." };
  const renames = new Map<string, Map<string, string>>();
  for (const { id, from, to } of changes.renameOptions ?? []) {
    const labels = renames.get(id) ?? new Map<string, string>();
    if (
      !source.fields.find((f) => f.id === id)?.options.includes(from) ||
      labels.has(from) ||
      changes.remove?.includes(id) ||
      changes.fields?.some((f) => f.id === id && f.options !== undefined)
    )
      return {
        error:
          "Rename each existing choice once, without removing the field or replacing its options.",
      };
    labels.set(from, to);
    renames.set(id, labels);
  }
  const rename = (id: string, value: string) => renames.get(id)?.get(value) ?? value;
  const fields = new Map(
    source.fields.map((f) => {
      if (!renames.size) return [f.id, f] as const;
      const next = mapRules(f, (r) => {
        if (!renames.has(r.source) || r.reference) return r;
        if (multiValue(r.op)) return { ...r, values: r.values?.map((v) => rename(r.source, v)) };
        return ["equals", "differs", "first"].includes(r.op)
          ? { ...r, value: rename(r.source, r.value) }
          : r;
      });
      if (renames.has(f.id)) {
        next.options = f.options.map((v) => rename(f.id, v));
        if (f.defaultValue) next.defaultValue = rename(f.id, f.defaultValue);
      }
      return [f.id, next] as const;
    }),
  );
  const touched = new Set<string>();
  for (const id of changes.remove ?? []) {
    if (!fields.delete(id)) return { error: "Unknown or duplicate removal. Check the field IDs." };
    touched.add(id);
  }
  for (const patch of changes.fields ?? []) {
    if (touched.has(patch.id)) return { error: "Each field can be changed only once." };
    touched.add(patch.id);
    const merged = { ...fields.get(patch.id), ...patch };
    const next = proposedField.safeParse(
      Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null)),
    );
    if (!next.success)
      return { error: `Check field ${patch.id}. ${next.error.issues[0]?.message}` };
    fields.set(patch.id, next.data);
  }
  let ids = changes.order ?? [...fields.keys()];
  if (changes.insertAfter) {
    const existing = source.fields.map((f) => f.id).filter((id) => fields.has(id));
    const added = ids.filter((id) => !existing.includes(id));
    const at = changes.insertAfter === "@start" ? 0 : existing.indexOf(changes.insertAfter) + 1;
    if (changes.order || !added.length || (!at && changes.insertAfter !== "@start"))
      return {
        error:
          "Use insertAfter with new fields and a remaining anchor ID or @start, without order.",
      };
    ids = existing.toSpliced(at, 0, ...added);
  }
  if (
    ids.length !== fields.size ||
    new Set(ids).size !== fields.size ||
    ids.some((id) => !fields.has(id))
  )
    return { error: "Order must include every remaining and added field ID exactly once." };
  const result = validate({
    ...source,
    title: changes.title ?? source.title,
    fields: ids.map((id) => fields.get(id)),
  });
  if (result.draft && isDeepStrictEqual(result.draft, source))
    return { error: "The proposed survey is unchanged." };
  return result;
}

function reviewOnly(input: Discussion) {
  if (input.mode === "chat") return true;
  const request = input.messages.at(-1)?.content ?? "";
  if (/^(?:how (?:do|can|would) (?:i|we)|what (?:if|would)|where (?:do|can) i)\b/i.test(request))
    return true;
  return (
    /^(?:please\s+)?(?:review|audit|check|test|explain|summari[sz]e|compare|list|show|what|which|how|where|why|who|when)\b/i.test(
      request,
    ) &&
    !/\b(?:create|build|make|add|insert|edit|update|change|rename|remove|delete|reorder|branch|route|fix|repair|modify|mark|set|move|swap|replace|clear|simplify|improve|shorten|rewrite|convert|split|merge|calculate)\b/i.test(
      request,
    )
  );
}

export function assistantTurn(
  db: Database,
  uid: string,
  input: Discussion,
  builder: boolean,
  scope: WorkspaceScope = {},
  progress?: (name: string) => void,
) {
  const requested = requestedSurveyLanguage(input.messages.at(-1)?.content ?? "");
  const language = !input.current.fields.length && requested ? requested : input.current.language;
  const turn: {
    builderLanguage?: string;
    tools: ToolSet;
    activity: string[];
    proposal?: AssistantProposal;
    clarification?: { question: string; choices: string[] };
    working?: AssistantProposal;
    writes: number;
    readOnly: boolean;
    chatMode: boolean;
    includeAnswers: boolean;
    document: boolean;
  } = {
    builderLanguage: builder ? language : undefined,
    tools: input.document
      ? {}
      : workspaceTools(db, uid, { includeAnswers: input.includeAnswers === true }, scope),
    document: !!input.document,
    activity: [],
    writes: 0,
    readOnly: reviewOnly(input),
    chatMode: input.mode === "chat",
    includeAnswers: !input.document && input.includeAnswers === true,
  };

  async function resolve(id?: string) {
    if (id === "current" || !id) {
      if (turn.working) return turn.working.draft;
      if (builder) return { ...input.current, language };
      if (id === "current") return;
      id = scope.surveyId;
    }
    if (!id || input.document) return;
    const [row] = await db.select().from(surveysTable).where(activeSurvey(uid, id));
    return row && toForm(row);
  }

  if (!input.document || builder) {
    turn.tools.askUser = tool({
      description:
        "Ask one necessary clarification before drafting or when several surveys match. Give 2–6 distinct short choices without IDs. The user can also type a reply.",
      inputSchema: z.strictObject({
        question: z.string().trim().min(1).max(240),
        choices: z
          .array(z.string().trim().min(1).max(100))
          .min(2)
          .max(6)
          .refine(
            (items) => new Set(items.map((item) => item.toLowerCase())).size === items.length,
          ),
      }),
      execute: async (request) => {
        if (turn.working || turn.proposal)
          return { error: "Finish or correct the existing draft first." };
        turn.clarification = request;
        return { waiting: true };
      },
    });
    const target = z
      .union([z.literal("current"), z.uuid()])
      .optional()
      .describe(
        "Defaults to the working draft, open builder or active saved survey, in that order.",
      );
    turn.tools.inspectSurvey = tool({
      description:
        "Explain questions, conditions, jumps and calculations, check validity and recommend improvements. Continue at nextQuestion.",
      inputSchema: z.strictObject({
        surveyId: target,
        fromQuestion: z.number().int().min(1).max(10).optional(),
      }),
      execute: async ({ surveyId, fromQuestion }) => {
        const form = await resolve(surveyId);
        return form ? inspectSurvey(form, fromQuestion) : { error: "Choose an available survey." };
      },
    });
    turn.tools.testSurvey = tool({
      description:
        "Trace one hypothetical phone path. Provide synthetic answers by question ID, empty string to skip an optional question. No calls or saved responses.",
      inputSchema: z.strictObject({ surveyId: target, examples }),
      execute: async ({ surveyId, examples }) => {
        const form = await resolve(surveyId);
        return form ? testSurvey(form, examples) : { error: "Choose an available survey." };
      },
    });
  }

  function stage(result: ReturnType<typeof validate>, more = false, source?: Form) {
    if (!result.draft) return { error: result.error };
    if (turn.proposal) return { error: "Only one proposal per message." };
    const draft = result.draft;
    const error = wordingError(draft, source);
    if (error) return { error };
    if (source && isDeepStrictEqual(source, draft))
      return { error: "The proposed survey is unchanged." };
    if (more) {
      turn.working = { draft, source };
      return {
        working: true,
        ids: draft.fields.map((f) => f.id),
        warnings: surveyWarnings(draft),
        next: "Use current for further edits or tests. Call finishSurvey when ready.",
      };
    }
    turn.proposal = { draft, source };
    turn.working = undefined;
    return { staged: true };
  }
  if (!turn.readOnly) {
    const iterative = !input.document || builder;
    turn.tools.createSurvey = tool({
      description:
        "Propose a complete new phone survey. Include id, text, kind and choices or rules. For revisions use editSurvey.",
      inputSchema: iterative ? createInput : createOnly,
      execute: async ({ continueEditing, ...draft }) => {
        if (turn.working) return { error: "Edit the working survey using current." };
        if (JSON.stringify(draft).includes("[redacted]"))
          return { error: "Remove redaction markers. Use editSurvey to preserve private details." };
        if (builder && draft.language !== language)
          return { error: `Use ${language} for the whole survey.` };
        return stage(
          validate(draft),
          iterative && continueEditing,
          builder && input.current.fields.length ? input.current : undefined,
        );
      },
    });
    if (iterative) {
      turn.tools.editSurvey = tool({
        description:
          (builder
            ? "Edit the open draft using surveyId 'current'."
            : "Edit a saved copy by surveyId, or use 'current' for a working draft.") +
          " Supply fields as patches with id and changed properties only. A new id with text and kind appends a question. Null clears optional properties. remove deletes IDs. order lists all resulting IDs for insertion or reordering. Combine related changes in one call.",
        inputSchema: editInput,
        execute: async ({ continueEditing, ...changes }) => {
          if ((builder || turn.working) && changes.surveyId !== "current")
            return { error: "Use current to edit the active draft." };
          const source = await resolve(changes.surveyId);
          if (!source) return { error: "Survey not found." };
          const result = editDraft(source, changes);
          if (result.error)
            return { error: result.error, availableIds: source.fields.map((f) => f.id) };
          return stage(result, continueEditing, turn.working ? turn.working.source : source);
        },
      });
      turn.tools.finishSurvey = tool({
        description:
          "Submit a validated working draft for human review after continueEditing. Never saves the survey.",
        inputSchema: z.strictObject({}),
        execute: async () =>
          turn.working
            ? stage(validate(turn.working.draft), false, turn.working.source)
            : { error: "No working draft." },
      });
    }
  }
  // A single model step can request many tools in parallel. Bound work per
  // request independently of the SDK's limit on sequential model calls.
  let remaining = 8;
  for (const [name, entry] of Object.entries(turn.tools)) {
    const writes = ["createSurvey", "editSurvey", "finishSurvey", "askUser"].includes(name);
    // The SDK announces inputs for a step before executing calls in parallel.
    if (writes)
      entry.onInputAvailable = () => {
        turn.writes++;
      };
    const execute = entry.execute;
    if (!execute) continue;
    entry.execute = async (args, options) => {
      if (options.abortSignal?.aborted || remaining-- <= 0)
        return { error: "Tool limit reached. Summarize the results already available." };
      if (writes && turn.writes > 1)
        return { error: "No changes made. Use a single survey mutation per step." };
      try {
        progress?.(name);
        return await execute(args, options);
      } catch {
        return { error: "This workspace action is temporarily unavailable." };
      }
    };
  }
  return turn;
}

export type AssistantTurn = ReturnType<typeof assistantTurn>;
