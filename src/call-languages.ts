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

import { type CallingLanguage, hasCalling, type Language } from "./shared";

// The opening exchange only establishes a language. Consent is a separate turn.
export const callGreetings: Record<CallingLanguage, string> = {
  English:
    "Hello. I’m Boli, an automated survey assistant. Which language are you most comfortable speaking?",
  Hindi: "नमस्कार। मैं बोली हूँ, एक स्वचालित सर्वेक्षण सहायक। आप किस भाषा में बात करना पसंद करेंगे?",
  Tamil: "வணக்கம். நான் போலி, தானியங்கி கருத்துக்கணிப்பு உதவியாளர். எந்த மொழியில் பேச உங்களுக்கு வசதியாக இருக்கும்?",
  Telugu: "నమస్కారం. నేను బోలి, ఆటోమేటెడ్ సర్వే సహాయకురాలిని. మీరు ఏ భాషలో మాట్లాడటానికి ఇష్టపడతారు?",
  Bengali: "নমস্কার। আমি বলি, একটি স্বয়ংক্রিয় সমীক্ষা সহকারী। আপনি কোন ভাষায় কথা বলতে স্বাচ্ছন্দ্য বোধ করেন?",
  Marathi: "नमस्कार. मी बोली, एक स्वयंचलित सर्वेक्षण सहाय्यक आहे. आपल्याला कोणत्या भाषेत बोलायला सोयीचे वाटेल?",
  Gujarati: "નમસ્તે. હું બોલી છું, એક સ્વયંસંચાલિત સર્વેક્ષણ સહાયક. તમને કઈ ભાષામાં વાત કરવી અનુકૂળ રહેશે?",
  Kannada: "ನಮಸ್ಕಾರ. ನಾನು ಬೋಲಿ, ಸ್ವಯಂಚಾಲಿತ ಸಮೀಕ್ಷಾ ಸಹಾಯಕಿ. ನಿಮಗೆ ಯಾವ ಭಾಷೆಯಲ್ಲಿ ಮಾತನಾಡಲು ಅನುಕೂಲವಾಗುತ್ತದೆ?",
  Malayalam: "നമസ്കാരം. ഞാൻ ബോലി, ഒരു ഓട്ടോമാറ്റിക് സർവേ സഹായി. ഏത് ഭാഷയിൽ സംസാരിക്കാനാണ് നിങ്ങൾക്ക് സൗകര്യം?",
  Punjabi: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਮੈਂ ਬੋਲੀ ਹਾਂ, ਇੱਕ ਸਵੈਚਾਲਿਤ ਸਰਵੇਖਣ ਸਹਾਇਕ। ਤੁਸੀਂ ਕਿਹੜੀ ਭਾਸ਼ਾ ਵਿੱਚ ਗੱਲ ਕਰਨਾ ਪਸੰਦ ਕਰੋਗੇ?",
  Odia: "ନମସ୍କାର। ମୁଁ ବୋଲି, ଏକ ସ୍ୱୟଂଚାଳିତ ସର୍ବେକ୍ଷଣ ସହାୟକ। ଆପଣ କେଉଁ ଭାଷାରେ କଥା ହେବାକୁ ପସନ୍ଦ କରିବେ?",
};

export function callOverrides(language: Language) {
  if (!hasCalling(language)) throw new Error("Unsupported calling language");
  return { initial_language_name: language, initial_bot_message: callGreetings[language] };
}
