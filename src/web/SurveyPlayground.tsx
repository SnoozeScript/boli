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

import { Check, CirclePlay, RotateCcw, Square, Volume2 } from "lucide-react";
import { useState } from "react";
import { blank, choices, type Field, fieldNames, visible, walk } from "../builder";
import { usePlayback } from "./builder/voice";
import { useInterfaceLanguage, useTranslation } from "./Language";
import { SurveyArtwork } from "./SurveyArtwork";
import { steps } from "./surveySteps";
import "./playground.css";

type Stage = (typeof steps)[number]["id"];
// Both branches ask five questions. Only one version of question 2 is shown.
export function feedbackQuestions(t: (key: string) => string): Field[] {
  return [
    {
      ...blank(t("Did you finish a working prototype at the hackathon?"), "prototype"),
      kind: "yesno",
    },
    {
      ...blank(t("Which feature are you most proud of?"), "feature"),
      rules: [{ source: "prototype", op: "equals", value: "Yes" }],
    },
    {
      ...blank(t("What stopped you from finishing?"), "blocker"),
      rules: [{ source: "prototype", op: "equals", value: "No" }],
    },
    {
      ...blank(t("How would you rate the support from mentors?"), "mentors"),
      kind: "rating",
      max: 5,
    },
    blank(t("What would you change for next time?"), "improvement"),
    { ...blank(t("Would you join this hackathon again?"), "return"), kind: "yesno" },
  ];
}

function QuestionAudio({ text }: { text: string }) {
  const t = useTranslation();
  const locale = useInterfaceLanguage();
  const [enabled, enable] = useState(false);
  const { player, state, error } = usePlayback(locale, text, false, enabled, () => {});
  const playing = state === "playing";
  return (
    <>
      <button
        className="demo-listen"
        type="button"
        onClick={() => {
          if (!enabled) enable(true);
          else if (playing) player?.stop();
          else player?.play();
        }}
        disabled={enabled && !player}
      >
        {playing ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
        {playing ? t("Stop audio") : t("Play")}
      </button>
      {error && <small role="status">{t("Question audio unavailable.")}</small>}
    </>
  );
}

export function SurveyPlayground() {
  const t = useTranslation();
  const [stage, show] = useState<Stage>("call");
  const [fields, setFields] = useState(() => feedbackQuestions(t));
  const [reply, setReply] = useState("");
  const [provided, setProvided] = useState(() => new Map<string, string>());
  const { answers, current } = walk(fields, provided);
  const ready = fields.every((field) => field.text.trim());
  const active = steps.find((step) => step.id === stage) ?? steps[1];
  const options = current ? choices(current) : [];
  const total = fields.length - 1;
  function clear() {
    setProvided(new Map());
    setReply("");
  }
  function restart() {
    clear();
    show("call");
  }
  function answer(value: string) {
    if (!current) return;
    const next = new Map(provided).set(current.id, value);
    setProvided(next);
    setReply("");
    if (!walk(fields, next).current) show("review");
  }
  return (
    <div className="playground">
      <div className="demo-stages">
        {steps.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={stage === id}
            aria-controls="demo-stage"
            disabled={id !== "write" && !ready}
            onClick={() => {
              if (id === "call" && !current) restart();
              else show(id);
            }}
          >
            <Icon aria-hidden="true" />
            {t(title)}
          </button>
        ))}
      </div>
      <div id="demo-stage">
        <div className="demo-story">
          <SurveyArtwork step={stage} />
          <p>{t(active.description)}</p>
        </div>
        <div className="demo-workspace">
          <div className="demo-toolbar">
            <span>
              {t("Test mode")} · {t("No phone calls")}
            </span>
            <button type="button" disabled={!ready} onClick={restart}>
              <RotateCcw aria-hidden="true" />
              {t("Restart")}
            </button>
          </div>
          {stage === "write" ? (
            <form
              className="demo-editor"
              onSubmit={(event) => {
                event.preventDefault();
                restart();
              }}
            >
              {fields.map((field, index) => {
                const rule = field.rules[0];
                const number = index === 0 ? 1 : rule ? 2 : index;
                return (
                  <label key={field.id}>
                    {t("Question")} {number} ·{" "}
                    {rule
                      ? `${t("If")} ${t("Question")} 1 ${t("is")} ${t(rule.value)}`
                      : t(fieldNames[field.kind])}
                    <input
                      dir="auto"
                      maxLength={400}
                      required
                      value={field.text}
                      onChange={(event) => {
                        clear();
                        setFields(
                          fields.map((item) =>
                            item === field ? { ...item, text: event.target.value } : item,
                          ),
                        );
                      }}
                    />
                  </label>
                );
              })}
              <button className="cta" type="submit" disabled={!ready}>
                {t("Try the agent")}
              </button>
            </form>
          ) : stage === "call" && current ? (
            <div className="demo-question" key={current.id}>
              <small>
                {t("Question")}{" "}
                <bdi>
                  {answers.size + 1} / {total}
                </bdi>
              </small>
              <h3 dir="auto" aria-live="polite">
                {current.text}
              </h3>
              <QuestionAudio text={current.text} />
              {options.length ? (
                <>
                  <div className="demo-options" data-kind={current.kind}>
                    {options.map((value) => (
                      <button type="button" key={value} onClick={() => answer(value)}>
                        {t(value)}
                      </button>
                    ))}
                  </div>
                  {current.kind === "rating" && (
                    <button type="button" className="plain" onClick={() => answer("")}>
                      {t("Skip")}
                    </button>
                  )}
                </>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (reply.trim()) answer(reply.trim());
                  }}
                >
                  <input
                    dir="auto"
                    aria-label={t("Your answer")}
                    placeholder={t("Type a reply…")}
                    value={reply}
                    maxLength={400}
                    onChange={(event) => setReply(event.target.value)}
                  />
                  <button type="submit" className="cta" disabled={!reply.trim()}>
                    {t("Send reply")}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="demo-results" aria-live="polite">
              <h3>{t("Results")}</h3>
              <dl>
                {fields
                  .filter((field) => visible(field, answers, fields))
                  .map((field) => {
                    const answer = answers.get(field.id);
                    return (
                      <div key={field.id}>
                        <dt dir="auto">{field.text}</dt>
                        <dd dir="auto">
                          {answer ? (
                            <>
                              <Check aria-hidden="true" />
                              {field.kind === "yesno" ? (
                                t(String(answer))
                              ) : field.kind === "rating" ? (
                                <bdi>{answer} / 5</bdi>
                              ) : (
                                answer
                              )}
                            </>
                          ) : answer === undefined ? (
                            t("No answers")
                          ) : (
                            t("Skipped")
                          )}
                        </dd>
                      </div>
                    );
                  })}
              </dl>
              <button
                type="button"
                className="cta"
                onClick={() => (current ? show("call") : restart())}
              >
                {current ? t("Continue") : t("Try again")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function DemoLink() {
  const t = useTranslation();
  return (
    <button
      type="button"
      className="demo-link"
      onClick={() => {
        const heading = document.getElementById("process-heading");
        heading?.focus({ preventScroll: true });
        heading?.scrollIntoView({ block: "start" });
      }}
    >
      <CirclePlay aria-hidden="true" />
      {t("Quick demo")}
    </button>
  );
}
