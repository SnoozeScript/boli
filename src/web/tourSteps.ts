// SPDX-License-Identifier: AGPL-3.0-or-later
// Selectors are scoped to the current workspace, editor, or dialog. Never use
// user-entered text (survey titles, phone numbers, etc.) as a tour heading.
type Step = [selector: string, heading: string, explanation: string];

const recipientChecks: Step[] = [
  [
    ".participation-choice",
    "Participation",
    "If the first question already asks for consent, use it for participation so the agent only asks once.",
  ],
  [
    ".retry-options",
    "Retries",
    "Leave retries off for one attempt. For busy or unanswered calls, choose the maximum retries and minimum wait. Each extra attempt can cost money.",
  ],
  [
    ".campaign-consent:has([name=consent]), .call-consent",
    "Consent",
    "Only check this after everyone listed has agreed to receive the call and you’re ready to authorize charges. The tour never changes this setting.",
  ],
];

export const guides = {
  workspace: [
    [
      'nav a[href="/dashboard"]',
      "Dashboard",
      "Start a survey here or check recent activity. You can skip this guide and replay it from Take a tour.",
    ],
    [
      ".survey-starter input",
      "Survey name",
      "Give your survey a name you’ll recognize in call history and responses.",
    ],
    [
      ".starter-language",
      "Survey language",
      "Choose the language you’ll write in. For phone surveys, choose a language that supports calling.",
    ],
    [
      ".starter-question textarea",
      "First question",
      "Write one short question as you’d like the agent to ask it aloud.",
    ],
    [
      ".starter-actions .cta",
      "Open builder",
      "Continue in Form Studio to add questions, choose answer types and test the conversation. Studio has its own tour.",
    ],
    [
      '.toolbar-slot a[href="/studio"]',
      "New survey",
      "Open an empty editor if you prefer to start from scratch.",
    ],
    [
      ".app-bar .assistant-trigger",
      "Assistant",
      "Describe a survey, attach a document or ask about your results. Review any proposed changes before applying them.",
    ],
    [
      'nav a[href="/surveys"]',
      "Surveys",
      "Open a saved survey and choose Try the agent. Test with text lets you practice without making a call.",
    ],
    [
      ".survey-history .search",
      "Surveys",
      "Search by survey name and use the column headings to change the order.",
    ],
    [
      ".survey-action button:first-child",
      "Edit",
      "Open the survey in Studio. When you change questions, check whether you’re saving a copy.",
    ],
    [
      ".survey-action button:not(.survey-delete)[aria-haspopup]",
      "Call",
      "Call one person or choose the list option to schedule a campaign. Both have a separate confirmation step.",
    ],
    [
      'nav a[href="/models"]',
      "AI models",
      "Connect a provider and choose which model helps draft questions, translate surveys or review responses.",
    ],
    [
      ".model-tabs",
      "AI models",
      "Use Connections to manage providers and the task settings to assign models to specific jobs.",
    ],
    [
      ".task-select",
      "AI models",
      "Choose a model for each task or keep the provider default. Save changes before testing the assistant.",
    ],
    [
      ".connection-toggle",
      "Connected providers",
      "Expand a connection to review its models and assignments before changing it.",
    ],
    [
      'nav a[href="/voice"]',
      "Voice Agents",
      "Connect a published Sarvam Voice Agent and verify its caller number before you enable paid calls.",
    ],
    [
      ".voice-heading a",
      "Setup guide",
      "Follow the agent setup instructions to configure the greeting, tools and outbound calling connection.",
    ],
    [
      ".voice-steps button, .voice-step-menu",
      "Agent setup",
      "Follow each setup step in order. Return to a previous step to check settings before connecting your agent.",
    ],
    [
      ".voice-greeting .dropdown",
      "Greeting",
      "Choose the language for the opening greeting and check how the agent asks about language and participation.",
    ],
    [
      ".voice-grid input, .voice-identity",
      "Agent setup",
      "Match the agent and version to your published configuration. Verify the outbound number before saving.",
    ],
    [
      ".voice-limit",
      "Calling limits",
      "Set the maximum number of recipients per day in IST. Check retry charges separately.",
    ],
    [
      ".voice-paid",
      "Schedule paid calls",
      "Enable paid calling only when you are ready to dial. Save the settings to apply the change.",
    ],
    [
      'nav a[href="/calls"]',
      "Call history",
      "Use Schedule calls to plan a campaign. Scheduled calls shows its status and dialing window. Individual results appear below as calls are reported.",
    ],
    [
      ".toolbar-slot button[aria-haspopup=dialog]",
      "Schedule calls",
      "Choose a saved survey that supports calling. With one eligible survey you may go straight to the campaign form.",
    ],
    [
      "#scheduled-heading",
      "Scheduled calls",
      "Find campaigns from all surveys here, including those still waiting to dial. Check status for an update or select the response count to review answers.",
    ],
    [
      ".dispatch-link, .dispatch-controls h3",
      "Outbound controls",
      "Check outbound limits and pauses before scheduling a batch.",
    ],
    [
      ".dispatch-controls input",
      "Block number",
      "Check a number carefully before blocking future outbound calls to it.",
    ],
    [".call-filters", "Call history", "Narrow the list to the calls you want to investigate."],
    [
      ".call-entry, .call-title",
      "Call status",
      "Open a call to see the outcome and any retry information.",
    ],
    [
      ".call-answers h2, .call-answers h3",
      "Survey answers",
      "Compare answers with the conversation. Correct any mistakes before confirming a response marked Needs review.",
    ],
    [
      ".call-play",
      "Play recording",
      "Listen to the original audio. Drag the playhead or change the playback speed when checking an unclear answer.",
    ],
    [
      ".call-again",
      "Call again",
      "Check for a pending retry before calling again. Re-enter the original number and confirm only when ready.",
    ],
    [
      ".call-transcript h2, .call-transcript h3",
      "Transcript",
      "Read the conversation turn by turn. When audio is available, select a line to hear it.",
    ],
    [
      'nav a[href="/responses"]',
      "Responses",
      "Compare phone answers with test runs. Responses marked Needs review stay out of totals until confirmed.",
    ],
    [
      ".response-filters nav",
      "Test runs",
      "Switch between real calls and practice runs. Use the status filter to find responses that need review.",
    ],
    [
      ".response-filters select",
      "Needs review",
      "Filter for calls needing review. Compare each answer with the transcript before confirming it.",
    ],
    [
      ".response-row, .phone-response, .response-detail header",
      "Review responses",
      "Open a response to read each answer alongside the question that was asked.",
    ],
    [
      'nav a[href="/trash"]',
      "Trash",
      "Restore a deleted survey here. Moving it to Trash keeps its responses and call history available.",
    ],
    [".restore-survey", "Restore", "Return a survey to your active survey list."],
    [
      ".purge-survey",
      "Delete permanently",
      "Check the survey name and read the confirmation carefully. A permanent deletion cannot be undone.",
    ],
    [
      'nav a[href="/docs/"]',
      "Docs",
      "Open the detailed setup guides and video walkthrough in a new tab.",
    ],
    [
      ".profile-name, .profile-info",
      "Profile",
      "Edit your display name here. Review the saved account details before changing them.",
    ],
    [
      ".profile-options .appearance-row",
      "Appearance",
      "Choose a theme and interface language. These preferences do not translate your survey.",
    ],
    [
      ".password-section summary",
      "Password",
      "Expand this section to change your account password.",
    ],
    [
      ".account-trigger",
      "Account",
      "Change your interface language or appearance, manage your profile or sign out. You can replay this guide from the menu.",
    ],
  ],
  studio: [
    [
      ".survey-title",
      "Survey name",
      "Welcome to Form Studio. Name your survey here. This guide only points things out and won’t edit your draft.",
    ],
    [
      ".survey-meta .kind-control",
      "Survey language",
      "Choose the language of your questions. Changing this setting on a draft leaves the wording as written.",
    ],
    [
      ".assist",
      "Draft with AI",
      "Describe the audience and goal or attach a document. Review questions and branches before applying the draft.",
    ],
    [
      ".builder-id button",
      "Field sidebar",
      "Open Fields to search for a question type. Switch to Outline to jump to a question. Group questions creates sections and repeats.",
    ],
    [
      ".field-card textarea",
      "Question",
      "Write one question at a time in natural spoken language. For example, ask “Did you attend the workshop?”",
    ],
    [
      ".field-bar .kind-control",
      "Fields",
      "Choose Yes / No for two paths, a choice field for fixed answers, or a long answer for a free response. Set options or limits below.",
    ],
    [
      ".field-card .options input",
      "Options",
      "Write distinct answers for the caller to choose from. Check how each choice will sound when spoken.",
    ],
    [
      ".question-settings summary",
      "Options",
      "Expand Options for hints, agent guidance, default answers and the message to use when a required answer is missing.",
    ],
    [
      ".field-foot label",
      "Required",
      "Turn this on when the caller must answer. For a conditional requirement, open Logic.",
    ],
    [
      ".field-tools",
      "Edit question",
      "Move, duplicate or remove this question. Remove conditions that depend on a question before deleting it.",
    ],
    [
      ".add-field",
      "Add question",
      "Add up to ten questions. Try a follow-up for people who said Yes, then a final question for everyone.",
    ],
    [
      ".edit-logic",
      "Logic",
      "Set when a question is asked, validate an answer or route it to a later question. Use an earlier answer for an Ask if rule.",
    ],
    [
      ".mode-switch button:last-of-type",
      "Flow",
      "For a Yes / No question, drag the No dot to the final question to skip a follow-up. Leave Yes on the default path.",
    ],
    [
      ".mode-switch button:first-of-type",
      "Editor",
      "Return to the editor to change the wording or answer types. Use Undo and Redo for recent edits.",
    ],
    [
      ".survey-translate",
      "Translate survey",
      "Select target languages and review each translation before saving. Translation requires a configured model.",
    ],
    [
      ".builder-tools .cta",
      "Save survey",
      "Resolve any validation messages first. Check the button label before saving changes or creating a copy. Edit returns a saved survey to editing.",
    ],
    [
      ".try-agent",
      "Try the agent",
      "Open Test and try both paths with text or voice. Save a practice response on a saved survey and find it under Responses → Test runs.",
    ],
    [
      ".inspector .panel-tabs button:last-of-type, .builder-tools .try-agent",
      "Tools",
      "Open Tools in the test panel to configure participation, check agent setup or open Call campaigns for a saved survey. Each panel has a guide.",
    ],
    [
      ".builder-id a",
      "Back to surveys",
      "Save your work before leaving. From Call history, choose Schedule calls for a guided campaign setup.",
    ],
  ],
  fields: [
    [
      ".panel-tabs button:first-of-type",
      "Fields",
      "Choose a type that fits the expected answer. Pick a field to add it to your draft.",
    ],
    [
      ".field-search input",
      "Find a field",
      "Search by name or expand a group below. Try rating, phone, date or Yes / No.",
    ],
    [
      ".picker details summary",
      "Common",
      "Use one choice for a single answer, multiple choice for several answers, or a number field for a quantity. Notes share information without collecting an answer.",
    ],
    [
      ".panel-tabs button:last-of-type",
      "Outline",
      "Jump to a question by name. The branch icon marks questions with conditions or links.",
    ],
    [
      ".panel-foot .campaign-trigger",
      "Group questions",
      "Name a section, select a range of questions and set repeats or a condition for the group.",
    ],
  ],
  flow: [
    [
      ".mode-switch button:last-of-type",
      "Flow",
      "Read the lines between questions to see which answer leads where. Pan and zoom to follow longer paths.",
    ],
    [
      '.flow-step[data-active="true"], .flow-step',
      "Question",
      "Select a question to inspect its logic. A default path continues in survey order.",
    ],
    [
      '.flow-step[data-active="true"] .answer-port, .answer-port',
      "Logic",
      "Drag an answer’s dot to a later question to skip intervening questions for that answer. Test every path before calling.",
    ],
    [
      ".mode-switch button:first-of-type",
      "Editor",
      "Return here to change questions and choices, then save the survey.",
    ],
  ],
  test: [
    [
      ".panel-tabs button:first-of-type",
      "Test",
      "Practice different answers to verify which questions are asked. Save the survey first to keep test responses.",
    ],
    [
      ".rehearsal-modes",
      "Test mode",
      "Choose a practice survey or rehearse with the connected agent when available.",
    ],
    [
      ".test-settings",
      "Survey language",
      "Choose the version you want to hear and check your voice settings.",
    ],
    [
      ".intro-demo .cta",
      "Start voice test",
      "Allow microphone access to speak your answers. This test runs in your browser without dialing a phone.",
    ],
    [
      ".text-test",
      "Test with text",
      "Type sample answers to check branches without a microphone. Finish and choose Save test response, then restart with different answers.",
    ],
    [
      ".agent-session, .demo-result",
      "Test runs",
      "Restart to test another route. Review completed answers before saving a test response.",
    ],
  ],
  logic: [
    [
      ".panel-tabs button:nth-of-type(2)",
      "Logic",
      "Select the question you want to change. Conditions can depend on earlier questions.",
    ],
    [
      ".logic-source",
      "Question",
      "Check the selected question before adding rules. Use Flow to inspect its connections.",
    ],
    [
      ".logic-editor > section:first-child:not(:has(h3 svg)) h3",
      "Ask if",
      "Choose a source, comparison and answer. Combine conditions to control when this question is asked.",
    ],
    [
      ".logic-editor h3:has(svg)",
      "After this question",
      "Add a link to the next question or the end. The first matching link wins. Otherwise sets the fallback when no rule matches.",
    ],
    [
      ".logic-editor section:has(> label input) h3",
      "Validate answer",
      "Set the rules that make an answer valid and write a short message explaining how to correct it.",
    ],
    [
      ".edit-in-flow",
      "Flow",
      "Connect answers to later questions and test both matching and non-matching answers.",
    ],
  ],
  tools: [
    [
      ".panel-tabs button:last-of-type",
      "Tools",
      "Find drafting, translation, audio and response analysis here. Available tools depend on the connected models and saved responses.",
    ],
    [
      ".model-tools .ai-pill",
      "Draft with AI",
      "Ask for a draft, review the proposed questions and apply only the changes you want.",
    ],
    [
      ".model-tools .logic-source",
      "Participation",
      "Choose a separate participation prompt or use a suitable first question so the agent doesn’t ask twice.",
    ],
    [
      ".inspector .panel-content > button:has(.lucide-cable)",
      "Agent setup",
      "Follow setup instructions for the greeting, voice agent and outbound connection. Check the published version before calling.",
    ],
    [
      ".inspector .panel-content > button:has(.lucide-phone)",
      "Direct call",
      "Enter one consenting recipient’s number, review the language and retry settings, then confirm only when ready to dial.",
    ],
    [
      ".inspector .campaign-trigger",
      "Call campaigns",
      "Choose a saved survey in a calling language. Open a campaign to import numbers and review the schedule.",
    ],
  ],
  assistant: [
    [
      ".sa-title",
      "Assistant",
      "Ask about the current page or describe the survey you want. Review any proposed changes before applying them.",
    ],
    [
      ".sa-history-button",
      "Chat history",
      "Reopen a previous conversation here. Use the plus button to start a new chat.",
    ],
    [
      ".sa-form textarea",
      "Draft with AI",
      "Describe the audience, goal, language and any follow-up questions. Send a message to refine the draft.",
    ],
    [
      ".sa-form .sa-row > button:first-child",
      "Attach survey brief",
      "Attach a PDF, Word document, text, Markdown or CSV file to use as a starting point.",
    ],
    [
      ".sa-mode",
      "Assistant mode",
      "Choose Chat for questions, Draft to propose edits, or Auto to let Boli choose.",
    ],
    [
      ".sa-review .cta",
      "Review",
      "Check each proposed change, then apply the draft or discard it. Save the survey in Studio.",
    ],
  ],
  audio: [
    [
      "#dialog-heading",
      "Questionnaire audio",
      "Generate spoken clips of the questions, including conditional questions. Check the language and voice model first. Model charges may apply.",
    ],
    [
      ".dialog-actions .cta, .clip a",
      "Generate audio",
      "Listen to the generated clips and download any you want to keep before closing this window.",
    ],
  ],
  insights: [
    [
      "#dialog-heading",
      "Response insights",
      "Check the selected model and response count. Free text may contain personal details. Review what will be shared before starting analysis.",
    ],
    [
      ".insights .cta, .insights h3",
      "Summary",
      "Compare findings to the numbered responses and the original answers before drawing conclusions.",
    ],
  ],
  section: [
    [
      ".section-form input",
      "Section name",
      "Name this group of questions or leave the name blank to ungroup it.",
    ],
    [
      ".section-form .dropdown",
      "From",
      "Choose the first and last question in the group. Check the repeat count and any conditions before applying.",
    ],
    [
      ".section-form .cta",
      "Group questions",
      "Check the resulting question count. Grouping changes the draft when you apply it.",
    ],
  ],
  translation: [
    [
      ".translation-toolbar",
      "Translate survey",
      "Choose languages to generate or switch between translated versions to check the wording.",
    ],
    [
      ".dialog-actions .cta",
      "Review translations",
      "Review questions, choices and branches before saving translations. Retry any failed languages separately.",
    ],
  ],
  setup: [
    [
      ".setup-links",
      "Voice Agents settings",
      "Open the voice connection settings or follow the setup guide in a separate tab.",
    ],
    [
      ".agent-setup summary",
      "Agent setup",
      "Work through each section to configure the greeting, agent instructions and tools. Publish the version you intend to use.",
    ],
  ],
  prepare: [
    [
      "#dialog-heading",
      "Call campaigns",
      "Save your survey in a supported calling language. Test each path before preparing a list of recipients.",
    ],
    [
      ".call-notice",
      "Agent setup",
      "Check the connection and paid calling settings in Voice Agents before scheduling.",
    ],
  ],
  choose: [
    [
      ".campaign-surveys button",
      "Choose a survey",
      "Select a saved survey for the campaign. If it’s disabled, check the reason beside it and update the survey in Studio.",
    ],
  ],
  schedule: [
    [
      ".campaign-setup, .call-notice",
      "Agent setup",
      "You can prepare a campaign here. To place paid calls, check Voice Agents for the connection and calling settings.",
    ],
    [
      ".campaign-panel > .campaign-nav",
      "History",
      "Switch between a new campaign and previous campaigns for this survey. Check pending calls before scheduling again.",
    ],
    [
      ".schedule > label input",
      "Campaign name",
      "Give this batch a recognizable name, such as “Workshop follow-up, June”. This won’t rename the survey.",
    ],
    [
      ".campaign-language .dropdown, .campaign-language",
      "Survey language",
      "Use Auto for language selection or choose a calling language. Review any required translation before continuing.",
    ],
    [
      ".recipient-list a[download]",
      "Download template",
      "Use the spreadsheet template for a list, or paste numbers below. Only include people who agreed to a call.",
    ],
    [
      ".recipient-actions button",
      "Upload Excel or CSV",
      "Choose a file, check the sheet and phone column, and mark the header row if present. Review invalid or duplicate numbers.",
    ],
    [
      "#campaign-numbers, .recipient-mapping",
      "Phone numbers",
      "Paste one number per line with + and country code. Ten-digit Indian mobiles get +91. With one number, choose Schedule calls to dial later.",
    ],
    [
      ".schedule .campaign-nav",
      "Schedule calls",
      "Direct call prepares a call now. Select Schedule calls to display the date and start time for one person.",
    ],
    [
      ".schedule input[type=date]",
      "Date",
      "Choose a future date or a later time today. Check the allowed calling hours.",
    ],
    [
      ".schedule input[type=time]",
      "Start",
      "Set the start time. Boli calculates the dialing window from the number of recipients. Resolve any timing warning.",
    ],
    [
      ".schedule > .row .dropdown",
      "Time zone",
      "Choose IST or UTC and check the displayed window in that time zone before reviewing.",
    ],
    ...recipientChecks,
    [
      ".schedule .cta",
      "Review calls",
      "Review the survey, caller, recipients, timing and possible charges. This step does not place calls. Scheduling requires a separate confirmation.",
    ],
  ],
  review: [
    [
      ".campaign-summary strong",
      "Review calls",
      "Verify the campaign, language, agent, outbound number and dialing window. Go back to correct anything.",
    ],
    [
      ".campaign-summary summary",
      "Phone numbers",
      "Expand the recipient count to check every number. Review the maximum paid attempts including retries.",
    ],
    ...recipientChecks,
    [
      ".campaign-setup",
      "Agent setup",
      "This is a preview. Connect an agent and enable calling before scheduling a paid campaign.",
    ],
    [
      ".dialog-actions .cta",
      "Schedule paid calls",
      "This submits the campaign for paid dialing. Only use it once you’ve checked every detail. Track the result in History.",
    ],
  ],
  history: [
    [
      ".campaign-panel > .campaign-nav, #dialog-heading",
      "History",
      "Review existing campaigns before creating another batch. Check pending or unresolved calls to avoid duplicates.",
    ],
    [
      ".campaign-history button",
      "Call history",
      "Refresh the import status before retrying. Some numbers may have been accepted even if others failed.",
    ],
  ],
  direct: [
    [".call-mode", "Calls", "Choose a single call or switch to a list for a scheduled campaign."],
    [
      ".call-survey",
      "Direct call",
      "Check the selected survey and speaking language. A direct call is for one person.",
    ],
    [
      ".direct-call .dropdown",
      "Starting language",
      "Check the greeting and choose Auto or a specific language available for this survey.",
    ],
    [
      ".direct-call input[type=tel]",
      "Phone number",
      "Enter the complete number including + and country code. For a retry, confirm it matches the original recipient.",
    ],
    ...recipientChecks,
    [
      ".direct-call .cta",
      "Call",
      "Submitting starts a paid call when live calling is enabled. Check the outcome in Call history.",
    ],
  ],
} satisfies Record<string, Step[]>;
export type Guide = keyof typeof guides;
