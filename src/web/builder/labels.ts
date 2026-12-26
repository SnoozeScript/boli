import { choices, type Field } from "../../builder";
import { fixedOptions } from "../../language";
import type { Language } from "../../shared";

export function spokenLabels(f: Field, language: Language) {
  return f.spokenOptions ?? fixedOptions(f.kind, language) ?? choices(f);
}
