# Assistant chat and tool review

All four findings have been addressed.

| Finding | Change | Regression coverage |
| --- | --- | --- |
| The answer-sharing control disappeared during refinement. | [Assist](../src/web/builder/Assist.tsx) keeps the active sharing control available during proposal review. Turning sharing off updates the next request and the history boundary. | The browser test enables sharing, requests a draft, stops sharing and checks the next request. |
| The assistant could describe different calls from those on the Responses screen. | [ResponsesPage](../src/web/ResponsesPage.tsx) passes the selected status to the assistant. [listResponses](../src/server/assistant-tools.ts) uses the table's page number, page size and [status predicate](../src/server/responses.ts) for the active view. Calls from Trash occupy their original positions with no identifying details. Only accepted responses can include individual answers. | Database tests compare timestamps in order on page two across all four status filters and the unfiltered view, with sharing on and off. They also check that a trashed survey produces only a placeholder. |
| Call history mixed campaigns. | [listCalls](../src/server/assistant-tools.ts) defaults to the selected campaign. Passing allCampaigns explicitly allows comparison. | The database fixture includes two campaigns on one survey, a failed call in the selected campaign and a newer call in the other one. |
| Revisions disappeared from the live transcript. | [Assist](../src/web/builder/Assist.tsx) records each successful exchange separately from the editable proposal. | Browser tests check prompt order after multiple revisions, discard and apply in Auto and Draft. |

## Verification

Run the [browser checks](../tests/browser-assistant.mjs) with `bun tests/browser-assistant.mjs` and a local Chrome installation. The fixture mounts the composer with scripted replies. For integration coverage, set `TEST_DATABASE_URL` to a disposable PostgreSQL database and run `bun test tests/assist*.test.* tests/models-ui.test.tsx tests/surveys.test.ts tests/survey-trash.test.ts`.

The browser checks and 65 automated tests passed. Live model behavior was not evaluated.
