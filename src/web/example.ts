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

import { blank, toDraft } from "../builder";
import type { Draft, templateLanguages } from "../shared";

const questions: Record<(typeof templateLanguages)[number], [string, string, string]> = {
  English: [
    "Have you used a phone for work or study?",
    "What did you use it for?",
    "What would you like to learn?",
  ],
  Hindi: [
    "क्या आपने काम या पढ़ाई के लिए फ़ोन का इस्तेमाल किया है?",
    "आपने फ़ोन का इस्तेमाल किस लिए किया?",
    "आपको क्या सीखना है?",
  ],
  Tamil: [
    "வேலைக்கோ படிப்புக்கோ நீங்கள் போனைப் பயன்படுத்தியிருக்கிறீர்களா?",
    "எதற்காகப் பயன்படுத்தினீர்கள்?",
    "நீங்கள் என்ன கற்றுக்கொள்ள விரும்புகிறீர்கள்?",
  ],
  Telugu: ["మీరు పని కోసం లేదా చదువు కోసం ఫోన్ వాడారా?", "దేనికి వాడారు?", "మీరు ఏం నేర్చుకోవాలనుకుంటున్నారు?"],
  Bengali: [
    "কাজ বা পড়াশোনার জন্য আপনি কি ফোন ব্যবহার করেছেন?",
    "কী কাজে ফোন ব্যবহার করেছেন?",
    "আপনি কী শিখতে চান?",
  ],
  Marathi: [
    "तुम्ही कामासाठी किंवा अभ्यासासाठी फोन वापरला आहे का?",
    "फोन कशासाठी वापरलात?",
    "तुम्हाला काय शिकायला आवडेल?",
  ],
  Gujarati: [
    "શું તમે કામ કે અભ્યાસ માટે ફોન વાપર્યો છે?",
    "તમે ફોન શા માટે વાપર્યો હતો?",
    "તમને શું શીખવાનું ગમશે?",
  ],
  Kannada: ["ನೀವು ಕೆಲಸಕ್ಕೆ ಅಥವಾ ಓದಿಗೆ ಫೋನ್ ಬಳಸಿದ್ದೀರಾ?", "ಫೋನ್ ಅನ್ನು ಯಾವ ಕೆಲಸಕ್ಕೆ ಬಳಸಿದಿರಿ?", "ನೀವು ಏನು ಕಲಿಯಲು ಬಯಸುತ್ತೀರಿ?"],
  Malayalam: [
    "നിങ്ങൾ ജോലിക്കോ പഠനത്തിനോ ഫോൺ ഉപയോഗിച്ചിട്ടുണ്ടോ?",
    "എന്തിനാണ് ഫോൺ ഉപയോഗിച്ചത്?",
    "നിങ്ങൾ എന്താണ് പഠിക്കാൻ ആഗ്രഹിക്കുന്നത്?",
  ],
  Punjabi: [
    "ਕੀ ਤੁਸੀਂ ਕੰਮ ਜਾਂ ਪੜ੍ਹਾਈ ਲਈ ਫ਼ੋਨ ਵਰਤਿਆ ਹੈ?",
    "ਤੁਸੀਂ ਫ਼ੋਨ ਕਿਸ ਕੰਮ ਲਈ ਵਰਤਿਆ ਸੀ?",
    "ਤੁਸੀਂ ਕੀ ਸਿੱਖਣਾ ਚਾਹੋਗੇ?",
  ],
  Odia: [
    "ଆପଣ କାମ କିମ୍ବା ପାଠପଢ଼ା ପାଇଁ ଫୋନ୍ ବ୍ୟବହାର କରିଛନ୍ତି କି?",
    "କେଉଁ କାମ ପାଇଁ ଫୋନ୍ ବ୍ୟବହାର କରିଥିଲେ?",
    "ଆପଣ କ’ଣ ଶିଖିବାକୁ ଚାହାନ୍ତି?",
  ],
  Assamese: [
    "আপুনি কাম বা পঢ়া-শুনাৰ বাবে ফোন ব্যৱহাৰ কৰিছেনে?",
    "কি কামত ফোন ব্যৱহাৰ কৰিছিল?",
    "আপুনি কি শিকিব বিচাৰে?",
  ],
};

export function example(language: (typeof templateLanguages)[number]): Draft {
  const [used, purpose, skill] = questions[language];
  return toDraft({
    title: "Digital skills",
    language,
    fields: [
      { ...blank(used, "q1"), kind: "yesno" },
      {
        ...blank(purpose, "q2"),
        kind: "long",
        rules: [{ source: "q1", op: "equals", value: "Yes" }],
      },
      { ...blank(skill, "q3"), kind: "long" },
    ],
  });
}
