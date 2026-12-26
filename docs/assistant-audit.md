# Survey assistant audit

The comparison covered Cacheforms’ builder request, graph digest, assistant agent, mutation guards, builder tools, workspace tools and assistant UI. Boli uses an ordered questionnaire with up to ten fields. Its existing field rules, forward routes, calculations and participation flag provide the building blocks for the same editing workflow.

| Area | Gap found in Boli | Implementation |
| --- | --- | --- |
| Current view | Page description and draft were attached to the oldest message. The model lacked selection and saved identity. | [Context resolver](../src/server/assistant-context.ts) adds the latest view to the final request, validates saved references against the owner and distinguishes unsaved changes. [Request schemas](../src/assistant.ts) check that selected questions exist. |
| Saved data | Lookups required rediscovering a survey and defaulted to phone responses. | [Workspace tools](../src/server/assistant-tools.ts) default to the active saved survey, survey search, response source and campaign where applicable. The assistant can compare other owned surveys using explicit filters. |
| Editing | One successful call ended the loop. Relabeling a choice could invalidate downstream rules. | [Survey actions](../src/server/assistant-actions.ts) support a working copy, insertion by anchor and dependent choice renames. Each edit validates the complete result. Failed edits leave the last valid version in place. |
| Review and testing | Invalid drafts could block assistance. A model had to infer the call path. | [Inspection and simulation](../src/server/assistant-inspect.ts) diagnose incomplete drafts and use the same validation and traversal as the builder. [Review warnings](../src/survey-audit.ts) highlight unreachable questions, repeated wording and long spoken lists. |
| User control | No structured clarification, progress detail or revision before applying. | [Assistant panel](../src/web/builder/Assist.tsx) offers suggested replies, displays tool progress and keeps the original comparison when refining a proposal. Stale proposals cannot be applied. |
| JSON-only models | Existing surveys were sent for full regeneration. | [Draft generation](../src/server/assistant.ts) shares the redacted view and merges changes against the original server-side survey. |

## Tool behavior

- For a straightforward request, `createSurvey` or `editSurvey` can return a validated proposal immediately. The latter accepts field patches, removals, full ordering, `insertAfter` and `renameOptions`. Field patches cover visibility, requirements, section gates, validation, calculations and forward jumps.
- For a longer request, `continueEditing` keeps a working copy within one turn. `inspectSurvey` checks the current version and `testSurvey` walks specific examples. Further edits target `current`. A final edit or `finishSurvey` produces one reviewable proposal. Competing mutations in one model step are rejected. The loop permits up to eight tool executions and eight model steps within a minute, with the final step reserved for text.
- `askUser` offers two to six alternatives. The user can supply their own answer. Explicit Chat mode always disables edits. Auto also recognizes common English review requests and limits tools for those turns.
- The activity stream carries registered tool names followed by a single final result. Raw tool arguments, intermediate drafts and rejected model output stay out of the stream. Existing JSON clients remain supported.

## Limits and verification

A simulation covers only the supplied examples. Warnings do not prove that every possible answer sequence is reachable. The model decides when to use additional tools. A proposal must pass structural validation even if the model skips simulation. Document turns disable workspace lookups. Workspace imports initially expose only creation, and the resulting proposal can be refined locally. Redaction cannot identify every personal detail in free text.

Boli keeps conversation state in the current panel. Persistent cross-page threads, a general graph editor and analytics layout tools are outside this survey workflow.

Run `bun run check` with `TEST_DATABASE_URL` pointing to a disposable PostgreSQL database for owner, campaign and response integration tests. AI tests use scripted provider replies. The browser smoke test uses an isolated mock workspace.
