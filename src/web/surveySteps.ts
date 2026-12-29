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

import { ClipboardList, ListChecks, PhoneCall } from "lucide-react";

export const steps = [
  {
    id: "write",
    icon: ClipboardList,
    label: "Write",
    title: "Write your questions",
    description: "Choose a language and decide which answers should lead to a follow-up.",
  },
  {
    id: "call",
    icon: PhoneCall,
    label: "Call",
    title: "Boli makes the call",
    description: "People who opt in answer in their own words, one question at a time.",
  },
  {
    id: "review",
    icon: ListChecks,
    label: "Review",
    title: "Review the answers",
    description: "Read each reply alongside its question or compare answers across calls.",
  },
] as const;
