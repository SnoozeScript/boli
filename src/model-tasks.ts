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
export type TaskModels = Partial<Record<TextTask | VoiceTask, string>>;
export type ModelProfile = {
  id: string;
  provider: "sarvam" | "custom";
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
export function assistantModel(models: ModelProfile[], task: AssistantTask) {
  return assignedModel(models, task) ?? models.find((item) => item.active);
}

export type ModelSelection = { id: string; model: string };
export type ModelSettings = {
  active: string | null;
  speech: string | null;
  tasks: Partial<Record<TextTask, ModelSelection>>;
  voice: Record<VoiceTask, string>;
};
export function modelSettings(models: ModelProfile[]): ModelSettings {
  const speech = models.find((item) => item.speech);
  const tasks: ModelSettings["tasks"] = {};
  for (const task of textTasks) {
    const choice = assignedModel(models, task);
    if (choice) tasks[task] = { id: choice.id, model: choice.model };
  }
  return {
    active: models.find((item) => item.active)?.id ?? null,
    speech: speech?.id ?? null,
    tasks,
    voice: {
      speak: speech?.tasks?.speak ?? voiceOptions.speak[0],
      audio: speech?.tasks?.audio ?? voiceOptions.audio[0],
      translate: speech?.tasks?.translate ?? voiceOptions.translate[0],
    },
  };
}
