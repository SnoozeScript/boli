export const languages = [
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
  "Assamese",
] as const;
export type Draft = { title: string; language: (typeof languages)[number]; questions: string[] };
export type Survey = Draft & { id: string };
export type Call = {
  id: string;
  surveyId: string;
  mode: "practice" | "phone";
  status: string;
  answers: (string | null)[] | null;
  createdAt: string;
};
export type Workspace = { surveys: Survey[]; calls: Call[]; live: boolean };
