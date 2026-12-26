# A cleaner Boli dashboard

**Design audit and implementation guide** · [Compare the layouts](dashboard-study.html) · [Boli dashboard source](../src/web/Dashboard.tsx)

Start with one saved survey and no calls. The dashboard has two jobs. A centered first-question field starts a voice survey, and a searchable list reopens recent work. **Overview** in the header holds the three counts, a link to responses and Refresh. Recent calls appear once a call exists.

Sarvam uses a small page title to orient the reader and the strongest type to signal what deserves attention. In Boli the display heading introduces a task. The list below uses quiet column labels, a single hairline between records and the same left edge for the title and language.

Open [the interactive study](dashboard-study.html) in a browser from this checkout. Switch **Before / After**, toggle **First visit**, **Dark** and **Assistant** in After, search for “Hindi”, then open a call. Before approximates the earlier Boli layout. After uses the workspace styles on the same representative markup. The comparison has a shared frame, simplified icons and assistant controls, and simulated data. It does not run the application. Keep it next to the repository’s styles and mark. Installed dependencies provide DM Sans, with a system fallback.

## 1. What Sarvam actually does

I inspected the signed-in light interface using computed CSS, element bounds and visual checks. The measurements below are CSS pixels. Font names are the families declared on the elements. The screenshot’s blue border and numbered marker belong to the comment tool.

| Live view | What gets attention | What recedes | What Boli can borrow |
| --- | --- | --- | --- |
| [Agents](https://indus.sarvam.ai/samvaad/build/my-agents) | A pale illustration, a large invitation and a prompt field. A dark creation action sits in the header. | The location label stays small. Search, recent work and templates form separate groups through space. | Keep creation above recent work. Offer a dedicated Surveys page for the full list. |
| [Home](https://indus.sarvam.ai/samvaad/home) | A key figure and chart share a light frame. | Recents sits directly on the white canvas. Chart color carries the data. | Keep one overview group. Give lists a heading and fine row rules. |
| [Outbound campaigns](https://indus.sarvam.ai/samvaad/deploy/campaigns) | A small illustration, a 20px serif heading and a dark primary action. | One supporting sentence and an outlined alternative. | Explain the first useful step in one sentence. Put its action beside the explanation. |
| [Agent Analytics](https://indus.sarvam.ai/samvaad/monitor/agent-analytics) | Filters, an underlined active tab and metrics above one graph. | Related numbers share a boundary. Only the selected metric gets a local tint. | On Responses, align filters and keep the active view legible without boxing every control. |

### Type is doing two different jobs

The two computed Latin stacks start with **Matter** and **Season Mix**. Both continue with **"Sarvam Indic", system-ui, sans-serif**. These are CSS declarations. They do not establish which file painted every glyph, the foundry, or the rights to reuse the fonts. The sampled elements had normal letter spacing.

| Measured role | First family | Size / line height | Weight | Visual purpose |
| --- | --- | ---: | ---: | --- |
| Agents invitation | Season Mix | 32 / 38.4 | 500 | Main invitation |
| Home metric value | Season Mix | 24 / 28.8 | 500 | A single number worth reading |
| Genie welcome, campaign empty state, expanded product name | Season Mix | 20 / 24 | 500 | Small expressive moment |
| Recents and Agent templates | Matter | 18 / 21.6 | 500 | Section boundary |
| Agents and Genie header labels | Matter | 16 / 19.2 | 400 | Location |
| Agent prompt | Matter | 16 / 24 | 400 | Writing |
| Search and Genie input | Matter | 15 / 22.5 and 15 / 24 | 400 | Input |
| Agent name and campaign explanation | Matter | 15 / 21.75 | 400 | Primary reading text |
| Table headings, time, suggestions and CTA label | Matter | 14 / 21 | 400 | Supporting information and actions |

Notice the reversal of a common dashboard pattern. **Recents is larger and heavier than Agents.** A person scanning the body needs to find the right section first. The rail and header already establish the page. The serif also appears on a key number, so its job extends beyond welcome screens.

### The surfaces and controls

| Measured detail | Effect |
| --- | --- |
| Outer gray `#F5F5F5`, 8px inset, one white `#FFFFFF` shell with 12px corners | The outer edge defines the workspace. The underlying body color differs from the visible shell. |
| Ink `#141414`, secondary `#525252`, quiet text and placeholders `#999999` | Two strong text levels carry almost everything. The quietest level is too faint for useful details on white. |
| Rules `#E6E6E6`, selection `#F0F0F0` | A thin rule separates groups. A local fill identifies the active destination. |
| 60px compact rail, 248px expanded navigation in the sampled desktop view, 16px icons inside 36px targets | The icons stay small while their hit areas remain generous. The expanded state has labels. |
| 64px top row, 28px horizontal inset, 36px pill action, 16px side padding, 8px icon gap | The action stands out through contrast. The sampled CTA has no shadow. |
| 48px vertical page padding, 72px between major Agents groups, 16px from Recents to search, 2px between name and metadata | Distance says which items belong together. Copy the relative spacing and adjust the largest gaps for Boli’s denser work. |
| Search 240 × 36 on desktop, table header around 54px, two-line row around 75px, 16px cell insets | Alignment makes each row easy to scan. The title and owner read as one object. |
| 720 × 138 main composer with 20px corners, 320px Genie pane in the marked layout, 12px composer corners inside it | Radius follows the size and purpose of the object. A multiline field has its own shape. |
| Header CTA transition 120ms, Genie suggestions 200ms for color and transform | Feedback is brief. The sampled suggestions use left-aligned lines with 12px vertical padding. |

Most color is small and local. The Genie mark and woven illustration, an agent avatar, chart marks and occasional status labels carry it. The page itself stays neutral. A Boli equivalent could use the existing mark, one green waveform and a green connected indicator. Avoid adding an illustration to every section.

### Where the reference breaks

With the same compact rail and Genie open, I measured the following on Agents.

| Viewport | Main pane | Remaining list width after gutters | Composer |
| --- | ---: | ---: | --- |
| 1440 × 900 | 1042 | 746 | 720, centered and visible |
| 834 × 828, as marked | 436 | 140 | 720, beginning at viewport x = −73 |

The pane starts at x = 69 in the smaller view. The composer overhangs **142px on each side**. The page keeps 148px of padding on both sides of the list, so a roughly 499px table sits inside 140px of usable width. That explains the cut-off text and little scrollbar in the screenshot. **Treat 720px as a maximum. Size the contents from the remaining pane.**

## 2. Translate the design to Boli

**Implementation note** — The comparison below records the starting point and design targets. The shared workspace now uses [workspace.css](../src/web/workspace.css) for the dashboard routes and [builder/assist.css](../src/web/builder/assist.css) for the assistant. Studio retains compact editing controls. The original CSS sketch in section 3 documents the proposed rollout and is superseded by those stylesheets.

Boli already has most of the right structure. [Sidebar.tsx](../src/web/Sidebar.tsx) supplies a collapsible rail, a mobile dialog and a toolbar slot. [Dashboard.tsx](../src/web/Dashboard.tsx) separates first use, survey history and call history. [workspace.css](../src/web/workspace.css) declares a named inline-size container on `.workspace-pane`. Keep those pieces.

| Before | After | Why |
| --- | --- | --- |
| 48px app bar, 13px title at 630, vertical breadcrumb divider and bottom rule | 64px desktop bar, 16px regular title, leave the initial header unlined. Add a hairline only when content scrolls under it. | The toolbar reads as part of the page. |
| 188 / 52px rail, tinted background, 32px rows and 13px links | 216 / 60px, white rail, 36px rows and 14px labels. Keep the existing 16px Lucide icons. | Five links and a bottom avatar menu keep the navigation short. |
| 13px controls, 6px corners and a green shadowed primary | Near-black 36px pill, 14px medium label, 16px side padding. Leave secondary actions as text or outlines. | One clear action establishes priority. Keep green for identity, links, focus and success. |
| Three tinted icon tiles inside one divided stats panel | An Overview popover with three aligned label and value rows. | The numbers align and the labels explain them. Keep Recent responses linked. |
| Two bordered `.sheet.history` blocks with 15px, weight 630 headings | Unboxed sections with 18px, weight 500 headings. Use 40px between sections and 16px before rows. | Space does the grouping once. The row rule still separates records. |
| Survey title, metadata, green Open and outlined Call spread across a row | 15px title over 14px metadata with a 2px gap. One linked identity area and a distinct trailing Call action. | The eye follows one left edge. Call stays separate from opening a survey. |
| 13px search with small rounded corners | 15px search, 36px high, up to 276px wide, full width when stacked | “Search by name or language” fits. Sarvam’s shorter placeholder needs less space. |
| Each call has a filled status badge | Plain status text, with a small green dot for connected. Keep the timestamp and disclosure chevron. | Status stays visible without a column of competing buttons. |
| “No surveys yet” with a small document icon | A restrained waveform, “Create your first survey”, a first-question field and a language selector | The first view makes the next step clear. Keep the existing route to Studio. |
| 15px semibold assistant welcome, three outlined buttons, 13px input | 20px display welcome, 14px suggestions divided by lines, 15px input with 12px corners | The prompts read as alternatives. The composer is the obvious place to write. |

### Fonts and color for production

**Keep DM Sans Variable for the first pass.** It is already loaded in [main.tsx](../src/web/main.tsx). Use 400 for reading, 450–500 for actions and section names. Remove inherited negative tracking on workspace text, including the explicit title, heading, count and CTA overrides. The Boli wordmark can keep its own tracking.

The study uses **Georgia Regular** for the 32px invitation, the 20px assistant welcome and 24px overview figures. It demonstrates the contrast at zero new download cost on devices with Georgia. It is a visual approximation of Season Mix. Check the numerals on target platforms. Use DM Sans with tabular figures for aligned time, response counts and dense comparisons. If the team wants the exact faces, first obtain suitable web licenses and test the real files against the same strings.

Boli originally imported only 600 for Noto Sans Devanagari, Bengali and Kannada. The workspace now includes 400 and 500 too. For regular survey text, load the script-specific 400 and 500 subsets as needed and name them in the workspace stack. Keep 600 for existing uses elsewhere. Test Marathi, Hindi, Bengali and Kannada titles mixed with Latin counts. Use natural tracking and at least 1.5 line height for multi-script rows. Check additional supported scripts on the actual target devices.

| Boli role | Proposed value | Use |
| --- | --- | --- |
| Ink / secondary | `#141414` / `#525252` | Main text / readable secondary text |
| Muted | `#666666` | Help and placeholders, 5.74:1 on white. Sarvam’s `#999999` gives 2.85:1. |
| Canvas / selected / hover | `#FFFFFF` / `#F0F0F0` / `#F7F7F7` | White content, selected nav, pointer hover |
| Separator / field outline | `#E6E6E6` / `#888888` | Decorative rule / identifiable input edge, 3.54:1 on white |
| Brand | `#14634F` | Existing Boli green for meaningful links, keyboard focus and connected state |
| Spacing | 2, 4, 8, 12, 16, 24, 32, 40, 64 | Name to metadata, control internals, section interiors, section separation and toolbar height |

## 3. Implementation

### A. Scope and appearance

[workspace.css](../src/web/workspace.css) sets shared colors and typography on `.shell`. [overview.css](../src/web/overview.css) targets the landing page with `.dashboard[data-overview="true"]`. Toolbar actions render through a portal outside the main element. Style those controls in `.toolbar-slot`. Studio shares the theme and retains its more compact toolbar.

| Role | Light | Dark |
| --- | --- | --- |
| Main surface | #FFFFFF | #191A1B |
| Text | #141414 | #F5F5F4 |
| Secondary text | #525252 | #C0C2C4 |
| Row separator | #E6E6E6 | #36383A |
| Accent | #14634F | #8BD9BB |

Use the CSS variables for these roles. The browser resolves `light-dark()` from the active color scheme. [Appearance.tsx](../src/web/Appearance.tsx) defaults to System and stores a manual choice under `boli.appearance` in this browser. Keep the two pickers synchronized. Reload in each mode and check dialogs, focus states, disabled actions and Studio.

**Account controls.** Sarvam groups Profile and Settings under the avatar, with Logout in a separate row below a fine divider. Boli places AI models above the bottom avatar, offers Profile and Appearance inside the menu and reserves the last row for Sign out. [Profile](../src/web/auth.tsx) shows the name, email, appearance choices and account ID. The pencil reveals the editable name. Change password expands in place. [profile.css](../src/web/profile.css) handles smaller screens and the collapsed sidebar.

### B. Preserve the workflows

- **Surveys.** In [Dashboard.tsx](../src/web/Dashboard.tsx), use a 36px icon tile, a flexible title and language column and a 120px Questions column. Below 561px of pane width, place the count beside the language. Remove the repeated Open label. Underline the title on hover and keyboard focus. Keep Call as a sibling button with its accessible label and existing dialog. Preserve the five-item dashboard limit, full search results and View all link.
- **Calls.** Keep native `details` and `summary`, evidence, responses and the link back to the survey. Keep the real status string. A connected call can have no recorded answers. Preserve the existing [response calculation](../src/web/DirectCall.tsx) and the “Recent responses” label. Leave [outbound controls](../src/web/DispatchPanel.tsx) clearly separated from history.
- **Assistant.** [Assist.tsx](../src/web/builder/Assist.tsx) puts the model, destination and optional answer sharing in the **Assistant** dropdown. Sharing starts off. When enabled, a removable indicator appears above the input. Keep the mode, attachment, dictation and send or stop controls in one row. [assist.css](../src/web/builder/assist.css) gives the conversation the space between the fixed header and composer. Long replies, document previews and actionable errors scroll together. A suggestion fills the prompt and gives it focus. An unavailable model needs a setup action.
- **Responses.** In [ResponsesPage.tsx](../src/web/ResponsesPage.tsx), keep Calls and Test runs distinct, use an active underline and preserve survey and campaign filters. Keep Partial and calculated values explicit. Carry over list typography only after checking expanded answers.
- **First use.** Keep the dashboard prompt in `.survey-starter`. Enter or the arrow opens an unsaved Studio draft with the selected language. Shift+Enter inserts a line break. Responses also uses `.first-survey` for several different empty states. A zero-result search should retain the search term and offer Clear search. It should never look like an empty account.

### C. Fit the pane before adding more space

Keep the frame within the viewport. The navbar takes the height its controls need, including a second row on narrow screens. Only `.workspace-pane` scrolls through the records. Give the navbar a 1px inset divider in `--line` when the pane scrolls past the top. Returning to the top clears the divider without shifting content. Check that the sidebar, account menu trigger and docked assistant stay in place at both ends of a long list.

| Available space | Behavior |
| --- | --- |
| Viewport above 1120px | Allow the normal assistant dock. Keep the existing fluid width. Cap the dashboard at 746px and the prompt at 720px. |
| Viewport 961–1120px | Retain the desktop rail and open the assistant over the page. |
| Viewport up to 960px | Keep Boli’s navigation drawer. Open the assistant as a dialog, with content centered up to 560px. At 834px the list can use the full workspace when the dialog closes. |
| Workspace pane up to 700px, at any viewport | Reduce gutters to 18px, stack search under the heading and move time below the call title. |
| Workspace pane up to 480px | Keep the counts in Overview. Let survey names wrap. Preserve the Call action and status. |
| Expanding the assistant | If expansion would leave less than 480px for the work pane, use the dialog instead. Restore the previous pane size on close. |

[AssistantDock.tsx](../src/web/AssistantDock.tsx) now switches to a modal at 1120px outside Builder and 769px in Builder. Change the `showModal()` decision together with the CSS. Keep focus inside the modal, support Escape and return focus to its trigger. In a split view, keep the working pane keyboard-accessible. Preserve the named container and `minmax(0, 1fr)`. For future prompt surfaces use `width: min(100%, 720px)`, `min-width: 0` and a flexible parent.

### D. Acceptance checks

1. Compare 1440, 1280, 1120, 961, 834, 390 and 320px. Repeat with expanded and compact navigation, assistant closed and open, and browser zoom at 200%. No page-level horizontal scroll, cut-off search hint or inaccessible action.
2. Check zero, one and six surveys, no search matches, long titles, multiple scripts, live calling off, missing assistant model and error recovery. At desktop height the first survey should be visible without scrolling.
3. Tab through New survey, search, a survey, Call, call details and assistant controls. Use a visible 2px green focus ring with 2px offset. Keep 36px desktop targets and aim for at least 44px on touch. Never rely on hover to reveal essential actions.
4. Use a short 120–160ms color change on pointer hover. Keep the existing reduced-motion support for the split pane. Avoid animating the list on search, keyboard navigation or refresh.
5. Compare the same records before and after. Check that the counts match, New survey still opens Studio, search still matches languages, and connected, partial and unanswered records stay distinguishable. Test with fixtures and mocked calls.
6. After implementing, run `bun run check` and compare screenshots of Dashboard, Surveys, Calls, Responses, Studio and sign-in. Review the shared controls for unintended changes.

**Decision to make after the first pass** — Compare the revised dashboard in DM Sans with its current version at the same size and with the same data. If it already feels easier to scan, keep the existing sans. Spend the next typography review on the welcome, the numerals and mixed-script rows, where the choice of font is most visible.
