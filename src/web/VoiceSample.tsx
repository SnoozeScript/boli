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

import { Pause, Play, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import recording from "./hand-pump.mp3";
import { useTranslation } from "./Language";

// The two exchanges from the Hindi practice recording, starting at 0.84s.
// Keep the original Hindi alongside the viewer's translation.
const lines = [
  [0, "क्या गाँव का हैंडपंप चल रहा है? हाँ, नहीं।", "Is the village hand pump working?"],
  [3.81, "नहीं, बंद है।", "No, it’s stopped working."],
  [5.92, "हैंडपंप कितने दिनों से खराब है?", "How many days has it been broken?"],
  [8.7, "तीन दिन से।", "For three days."],
] as const;

// Peak amplitudes of the clip, square-root compressed for the small display.
const peaks = [
  2, 28, 24, 9, 29, 22, 20, 25, 19, 25, 24, 28, 23, 22, 16, 2, 28, 27, 21, 24, 26, 20, 5, 2, 20, 24,
  21, 18, 12, 30, 27, 20, 19, 8, 2, 2, 2, 2, 29, 27, 28, 18, 25, 24, 22, 17, 2, 29, 22, 24, 28, 28,
  27, 13, 2, 2, 28, 24, 16, 22, 2, 2, 2, 2,
];
const bars = peaks
  .map((height, i) => {
    const x = i * 5 + 2;
    return `M${x} ${16 - height / 2}v${height}`;
  })
  .join("");

export function VoiceSample() {
  const t = useTranslation();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const finished = time >= 10;
  const [, hindi, translation] = lines.findLast(([start]) => time >= start) ?? lines[0];

  function toggle() {
    const clip = audio.current;
    if (!clip) return;
    if (!clip.paused) return clip.pause();
    if (clip.ended) clip.currentTime = 0;
    clip.play().catch(() => {
      if (clip.error) setFailed(true);
    });
  }

  return (
    <div className="voice-player">
      <audio
        ref={audio}
        src={recording}
        preload="none"
        onPlaying={() => setPlaying(true)}
        onTimeUpdate={(e) => setTime(Math.min(10, e.currentTarget.currentTime))}
        onPause={() => setPlaying(false)}
        onEnded={() => setTime(10)}
        onError={() => setFailed(true)}
      >
        <track kind="captions" src="/checkpoint2/hand-pump.vtt" srcLang="hi" label="हिन्दी" />
      </audio>
      {failed ? (
        <a href="/checkpoint2/#result">{t("Read the answers")}</a>
      ) : (
        <button type="button" className="voice-toggle" onClick={toggle}>
          <span className="voice-play">
            {playing ? <Pause /> : finished ? <RotateCcw /> : <Play />}
          </span>
          <span className="voice-track">
            <span className="voice-label">
              <b>{playing ? t("Pause") : finished ? t("Replay") : t("Listen to a sample")}</b>
              <span>{t("Hindi")}</span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 320 32" preserveAspectRatio="none">
              <path d={bars} />
              <path
                className="voice-progress"
                d={bars}
                style={{ clipPath: `inset(0 ${100 - time * 10}% 0 0)` }}
              />
            </svg>
          </span>
          <time dir="ltr">0:{finished ? "10" : String(Math.ceil(10 - time)).padStart(2, "0")}</time>
        </button>
      )}
      {!failed && (playing || time > 0) && (
        <div className="voice-caption">
          {finished ? (
            <dl aria-label={t("Saved answers")} aria-live="polite">
              <dt>{t(lines[0][2])}</dt>
              <dd>{t("No")}</dd>
              <dt>{t(lines[2][2])}</dt>
              <dd>{t("3 days")}</dd>
            </dl>
          ) : (
            <>
              <b lang="hi" dir="ltr">
                {hindi}
              </b>
              <small>{t(translation)}</small>
            </>
          )}
        </div>
      )}
    </div>
  );
}
