export const pages = {
  Dashboard: {
    description:
      "Dashboard shows survey and language counts, recent responses, surveys and calls. Enter a name, language and first question and choose Open builder, or start a Blank survey.",
    suggestions: [
      "Summarize my workspace",
      "Which surveys have responses?",
      "Draft a short feedback survey",
    ],
  },
  Surveys: {
    description:
      "Surveys lists saved questionnaires. Search by title or language and sort using column headings or the compact sort menu. Open a survey to edit it or try the agent. Saving a changed survey makes a separate copy.",
    suggestions: [
      "Review my latest survey for skip logic",
      "List surveys by language",
      "Draft a customer satisfaction survey",
    ],
  },
  Responses: {
    description:
      "Responses shows saved answers. Switch between Calls and Test runs and filter by survey. Open a row to see the answers or return to its survey.",
    suggestions: [
      "Summarize my latest test runs",
      "Compare phone and test responses",
      "How do I collect more responses?",
    ],
  },
  "Call history": {
    description:
      "Call history lists the latest 100 phone attempts. The survey filter narrows those 100 attempts. Open a row to check its outcome and reported answers. Test runs are under Responses.",
    suggestions: [
      "Show recent call outcomes",
      "Where do I see answers?",
      "Which campaigns are scheduled?",
    ],
  },
  "AI models": {
    description:
      "AI models lets you save Sarvam Token Factory and OpenAI-compatible endpoints. Load models from a connection, choose defaults and assign models to Auto, Chat, survey drafting, response insights and practice replies. Save changes to apply them. Voice and translation use a separate Sarvam key. Testing a connection can incur charges.",
    suggestions: [
      "How do I connect DeepSeek?",
      "Can I add a custom endpoint?",
      "How do I turn on voice and translation?",
    ],
  },
  Account: {
    description:
      "Profile shows your Boli account ID and settings for name, interface language, appearance and password. Changing your password signs out other sessions.",
    suggestions: [
      "Where is my account ID?",
      "How do I set up voice?",
      "How do I change my password?",
    ],
  },
  Builder: {
    description:
      "The survey builder has a field palette on the left, questions in the middle, and Test, Logic and Tools in the inspector. Flow shows links. Review AI drafts before applying them and save a copy to keep changes.",
    suggestions: ["Review my survey", "How do I add skip logic?", "How do I test the call?"],
  },
} as const;
export type Screen = keyof typeof pages;
