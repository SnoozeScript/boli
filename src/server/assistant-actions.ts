import { isDeepStrictEqual } from "node:util";
import { type ToolSet, tool } from "ai";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AssistantProposal, Discussion } from "../assistant";
import { type Form, field, formSchema, toForm } from "../builder";
import { languages } from "../shared";
import { workspaceTools } from "./assistant-tools";
import type { Database } from "./db";
import { surveysTable } from "./schema";

const strictField = field.strict();
const question = z.object({ id: field.shape.id }).catchall(z.unknown());
const edit = z.object({
  surveyId: z.union([z.literal("current"), z.uuid()]),
  title: formSchema.shape.title.optional(),
  fields: z.array(question).max(10).optional(),
  remove: z.array(field.shape.id).max(10).optional(),
  order: z.array(field.shape.id).min(1).max(10).optional(),
});

function validate(source: unknown) {
  const parsed = formSchema.safeParse(source);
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
export function editDraft(source: Form, changes: z.infer<typeof edit>) {
  const fields = new Map(source.fields.map((f) => [f.id, f]));
  const touched = new Set<string>();
  for (const id of changes.remove ?? []) {
    if (!fields.delete(id)) return { error: "Unknown or duplicate removal. Check the field IDs." };
    touched.add(id);
  }
  for (const patch of changes.fields ?? []) {
    if (touched.has(patch.id)) return { error: "Each field can be changed only once." };
    touched.add(patch.id);
    const merged = { ...fields.get(patch.id), ...patch };
    const next = strictField.safeParse(
      Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null)),
    );
    if (!next.success)
      return { error: `Check field ${patch.id}. ${next.error.issues[0]?.message}` };
    fields.set(patch.id, next.data);
  }
  const ids = changes.order ?? [...fields.keys()];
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

export function assistantTurn(db: Database, uid: string, input: Discussion, builder: boolean) {
  const turn: {
    tools: ToolSet;
    activity: string[];
    proposal?: AssistantProposal;
    readOnly: boolean;
    includeAnswers: boolean;
  } = {
    tools: workspaceTools(db, uid, { includeAnswers: input.includeAnswers === true }),
    activity: [],
    readOnly: input.mode === "chat",
    includeAnswers: input.includeAnswers === true,
  };
  function stage(result: ReturnType<typeof validate>, source?: Form) {
    if (!result.draft) return { error: result.error };
    if (turn.proposal) return { error: "Only one proposal per message." };
    turn.proposal = { draft: result.draft, source };
    return { staged: true };
  }
  if (!turn.readOnly) {
    turn.tools.createSurvey = tool({
      description:
        "Propose a new phone survey for review. Include id, text, kind and any options or rules for each field. Use editSurvey for revisions.",
      inputSchema: z.object({
        title: formSchema.shape.title,
        language: z.enum(languages),
        fields: z.array(question).min(1).max(10),
      }),
      execute: async (draft) => {
        if (builder && draft.language !== input.current.language)
          return { error: "Use the selected builder language." };
        for (const f of draft.fields) {
          const parsed = strictField.safeParse(f);
          if (!parsed.success)
            return { error: `Check field ${f.id}. ${parsed.error.issues[0]?.message}` };
        }
        return stage(validate(draft));
      },
    });
    turn.tools.editSurvey = tool({
      description:
        (builder
          ? "Edit the open draft using surveyId 'current'."
          : "Edit a copy of a saved survey. Find it with listSurveys then readSurvey and use its surveyId.") +
        " Provide fields as patches with id and changed properties only, or a new id, text and kind to append. Null clears optional properties. remove lists IDs to delete. order lists all resulting IDs if reordering. All changes are staged for review.",
      inputSchema: edit,
      execute: async (changes) => {
        let source: Form;
        if (builder) {
          if (changes.surveyId !== "current")
            return { error: "Only the open draft can be edited in the builder." };
          source = input.current;
        } else {
          if (changes.surveyId === "current") return { error: "Select a saved survey first." };
          const [row] = await db
            .select()
            .from(surveysTable)
            .where(and(eq(surveysTable.ownerId, uid), eq(surveysTable.id, changes.surveyId)));
          if (!row) return { error: "Survey not found." };
          source = toForm(row);
        }
        return stage(editDraft(source, changes), source);
      },
    });
  }
  // A single model step can request many tools in parallel. Bound work per
  // request independently of the SDK's limit on sequential model calls.
  let remaining = 8;
  for (const entry of Object.values(turn.tools)) {
    const execute = entry.execute;
    if (!execute) continue;
    entry.execute = async (args, options) => {
      if (options.abortSignal?.aborted || remaining-- <= 0)
        return { error: "Tool limit reached. Summarize the results already available." };
      try {
        return await execute(args, options);
      } catch {
        return { error: "This workspace action is temporarily unavailable." };
      }
    };
  }
  return turn;
}

export type AssistantTurn = ReturnType<typeof assistantTurn>;
