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

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  KeyRound,
  PhoneOutgoing,
  Workflow,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { agentPrompts } from "../agent-prompts";
import { type CallingLanguage, callingLanguages } from "../shared";
import { Dropdown } from "./Dropdown";
import { Snippet } from "./SetupSnippet";

const steps = [
  ["Create agent", "Start in Sarvam"],
  ["Add prompts", "Variables and instructions"],
  ["Set voice", "Languages and version"],
  ["Connect", "Link and verify in Boli"],
] as const;
export const connectStep = steps.length - 1;

function CreateAgent() {
  return (
    <>
      <h2>Create your agent in Sarvam</h2>
      <p>
        One agent can run all your surveys. Boli supplies the questions and language for each call.
      </p>
      <a
        href="https://indus.sarvam.ai/samvaad/build/my-agents"
        className="voice-open"
        target="_blank"
        rel="noreferrer"
      >
        Open Sarvam Voice Agents <ArrowUpRight />
      </a>
      <ol>
        <li>Choose the workspace that will own your agent and phone line.</li>
        <li>
          Select <strong>Create from scratch</strong> and give your agent a name.
        </li>
        <li>
          Choose <strong>Create agent</strong>. Keep the editor open in the other tab.
        </li>
      </ol>
      <div className="voice-needs">
        <h3>What you’ll need to connect</h3>
        <ul>
          <li>
            <Workflow /> A committed agent version
          </li>
          <li>
            <PhoneOutgoing /> An outbound phone line
          </li>
          <li>
            <KeyRound /> A Voice Agents workspace key
          </li>
        </ul>
      </div>
    </>
  );
}

type Greeting = { language: CallingLanguage; change: (language: CallingLanguage) => void };

function AddPrompts({ language, change }: Greeting) {
  const prompts = agentPrompts(language);
  return (
    <>
      <h2>Add variables and prompts</h2>
      <p>In the Sarvam editor, use these exact variable names. Leave the input defaults empty.</p>
      <div className="voice-substep">
        <h3>Variables → Input variables → Add</h3>
        <p>
          Create <code>survey_title</code> and <code>survey_questions</code> separately. Keep{" "}
          <strong>Include in context</strong> on for both.
        </p>
      </div>
      <div className="voice-substep">
        <h3>Variables → Output variables → Add</h3>
        <p>
          Name the output <code>survey_answers</code>. Select <strong>String</strong>, paste the
          extraction prompt and choose <strong>Create Variable</strong>.
        </p>
        <Snippet name="survey_answers extraction" value={prompts.extraction} />
      </div>
      <div className="voice-substep">
        <div className="voice-greeting">
          <h3>Instructions</h3>
          <label>
            Greeting language
            <Dropdown
              aria-label="Greeting language"
              value={language}
              options={callingLanguages.map((value) => ({ value, label: value }))}
              onValueChange={(value) => change(value as CallingLanguage)}
            />
          </label>
        </div>
        <p>Paste the greeting and agent prompt into their separate editors.</p>
        <Snippet name="Greeting" value={prompts.greeting} />
        <Snippet name="Agent prompt" value={prompts.instructions} />
        <p className="voice-note">
          Replace <code>@survey_title</code> by typing <code>@</code> and picking
          <strong> survey_title</strong> from the menu. Repeat for <code>@survey_questions</code>.
          Both names should appear as variable chips.
        </p>
      </div>
    </>
  );
}

function SetVoice({ language }: Pick<Greeting, "language">) {
  return (
    <>
      <h2>Set languages and voice</h2>
      <p>
        In Sarvam, open <strong>Settings → Language personalisation</strong>.
      </p>
      <div className="voice-substep">
        <h3>Languages allowed · {callingLanguages.length}</h3>
        <p>{callingLanguages.join(", ")}</p>
        <dl className="voice-settings">
          <dt>Starting language</dt>
          <dd>{language} · match your greeting</dd>
          <dt>Switch language during call</dt>
          <dd>On</dd>
          <dt>Auto-detected language switch</dt>
          <dd>On</dd>
          <dt>Switch after</dt>
          <dd>Quick</dd>
        </dl>
      </div>
      <div className="voice-substep">
        <h3>Voice and pacing</h3>
        <p>
          Choose a formal voice under <strong>Voice</strong> and select <strong>Use</strong>. For a
          different voice in each language, enable <strong>Per-language voices</strong>.
        </p>
        <p>
          Set speaking speed to <strong>0.90×</strong>, turn-taking to <strong>Relaxed</strong> and
          background to <strong>No sound</strong>. Allow interruptions. Regenerate and save
          translations for the greeting and reminders.
        </p>
        <a className="return-link" href="/docs/#settings" target="_blank" rel="noreferrer">
          Voice and reminder settings <ArrowUpRight />
        </a>
      </div>
      <p className="voice-note">
        <strong>Commit your version.</strong> Open the draft menu, choose{" "}
        <strong>Commit agent</strong>, add a note and select <strong>Commit</strong>. Keep the
        committed version number for Boli.
      </p>
    </>
  );
}

export function VoiceSetup({
  step,
  go,
  busy,
  children,
}: {
  step: number;
  go: (step: number) => void;
  busy: boolean;
  children: (back: () => void) => ReactNode;
}) {
  const [language, change] = useState<CallingLanguage>("English");
  const [expanded, setExpanded] = useState(false);
  const [completed, setCompleted] = useState<number[]>([]);
  const guide = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  function move(next: number) {
    if (busy) return;
    go(next);
    setExpanded(false);
    panel.current?.focus({ preventScroll: true });
    guide.current?.closest(".workspace-pane")?.scrollTo(0, 0);
  }

  return (
    <div className="voice-setup" ref={guide}>
      <div className="voice-progress">
        <button
          type="button"
          className="voice-step-menu"
          aria-expanded={expanded}
          aria-controls="voice-milestones"
          onClick={() => setExpanded(!expanded)}
        >
          <span>
            Step {step + 1} of {steps.length}
          </span>
          {steps[step]?.[0]} <ChevronDown />
        </button>
        <nav id="voice-milestones" className="voice-steps" aria-label="Voice agent setup">
          {steps.map(([label, hint], index) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              aria-current={step === index ? "step" : undefined}
              onClick={() => move(index)}
            >
              <span aria-hidden="true">
                {completed.includes(index) && step !== index ? <Check /> : index + 1}
              </span>
              <b>{label}</b>
              <small>{hint}</small>
            </button>
          ))}
        </nav>
      </div>
      <section ref={panel} className="voice-content" tabIndex={-1} aria-label={steps[step]?.[0]}>
        {step < connectStep && (
          <section className="voice-guide">
            {step === 0 && <CreateAgent />}
            {step === 1 && <AddPrompts language={language} change={change} />}
            {step === 2 && <SetVoice language={language} />}
            <div className="voice-actions">
              {step === 0 ? (
                <button type="button" className="plain" onClick={() => move(connectStep)}>
                  I already have an agent
                </button>
              ) : (
                <button type="button" onClick={() => move(step - 1)}>
                  <ArrowLeft /> Back
                </button>
              )}
              <button
                type="button"
                className="cta"
                onClick={() => {
                  if (!completed.includes(step)) setCompleted([...completed, step]);
                  move(step + 1);
                }}
              >
                Next · {steps[step + 1]?.[0]} <ArrowRight />
              </button>
            </div>
          </section>
        )}
        {/* Keep unsaved connection fields in memory when revisiting earlier steps. */}
        <div hidden={step !== connectStep}>{children(() => move(connectStep - 1))}</div>
      </section>
    </div>
  );
}
