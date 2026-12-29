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

import { Check, Phone, SlidersHorizontal } from "lucide-react";
import type { steps } from "./surveySteps";

type Step = (typeof steps)[number]["id"];

function Branches() {
  return (
    <>
      <path
        d="M180 84v15q0 10-10 10h-68q-10 0-10 10v16m88-43v7q0 10 10 10h68q10 0 10 10v16"
        stroke="#7889c9"
        strokeWidth="2"
      />
      <circle cx="180" cy="105" r="5" fill="#667dc7" />
      <g className="art-paper">
        <rect x="80" y="27" width="200" height="60" rx="13" />
        <rect x="29" y="130" width="126" height="46" rx="11" />
        <rect x="205" y="130" width="126" height="46" rx="11" />
      </g>
      <rect x="94" y="40" width="34" height="34" rx="9" fill="#637cd7" />
      <SlidersHorizontal x="102" y="48" size="18" color="white" />
      <path stroke="#929dc1" strokeWidth="6" d="M143 51h98" />
      <path stroke="#d9dff2" strokeWidth="6" d="M143 64h65M75 153h59M251 153h59" />
      <circle cx="53" cy="153" r="10" fill="#6179d2" />
      <Check x="46" y="146" size="14" color="white" strokeWidth="3" />
      <circle cx="229" cy="153" r="9" stroke="#c1c9e3" strokeWidth="2" />
    </>
  );
}

function Conversation() {
  return (
    <>
      {[57, 76, 96, 119, 145].map((r) => (
        <circle key={r} cx="180" cy="104" r={r} stroke="#e38852" opacity={1 - r / 166} />
      ))}
      <g className="art-paper">
        <circle cx="180" cy="104" r="44" />
      </g>
      <Phone x="161" y="85" size="38" color="#d96428" fill="#d96428" strokeWidth="1.3" />
      {[1, -1].map((side) => (
        <g key={side} transform={`translate(180 104) scale(${side} 1)`}>
          {[4, 12, 23, 10, 33, 51, 28, 13, 32, 20, 9, 15, 4, 2].map((height, i) => (
            <path
              key={height}
              d={`M${64 + i * 7} ${-height / 2}v${height}`}
              stroke="#e77032"
              strokeWidth="4"
            />
          ))}
        </g>
      ))}
    </>
  );
}

function Report() {
  return (
    <>
      <g transform="rotate(-6 180 104)">
        <rect x="68" y="41" width="222" height="144" rx="14" stroke="#b4d9ca" fill="#f3fff8" />
      </g>
      <g className="art-paper">
        <rect x="70" y="30" width="220" height="146" rx="14" />
      </g>
      <path d="M71 68h218M71 103h218M71 138h218M174 69v106" stroke="#e6efeb" />
      <path d="M92 50h60" stroke="#7da798" strokeWidth="6" />
      <path d="M253 51h16" stroke="#b9d9ce" strokeWidth="6" />
      {[72, 40, 55].map((width, i) => (
        <g key={width} transform={`translate(0 ${86 + i * 35})`}>
          <circle cx="96" r="7" fill="#c8e9dd" />
          <path stroke="#dbe8e4" strokeWidth="5" d="M115 0h38" />
          <path stroke="#58aa90" strokeWidth="7" d={`M192 0h${width}`} />
        </g>
      ))}
      <circle cx="280" cy="156" r="25" fill="#20765d" stroke="white" strokeWidth="4" />
      <Check x="267" y="143" size="26" color="white" strokeWidth="3" />
    </>
  );
}

const illustrations = { write: Branches, call: Conversation, review: Report };

export function SurveyArtwork({ step }: { step: Step }) {
  const Illustration = illustrations[step];
  return (
    <div className="survey-art" data-step={step}>
      <svg aria-hidden="true" viewBox="0 0 360 208" fill="none" strokeLinecap="round">
        <Illustration />
      </svg>
    </div>
  );
}
