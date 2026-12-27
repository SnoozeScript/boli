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

import { canAskParticipation } from "../builder";
import type { Draft } from "../shared";
import { useTranslation } from "./Language";

export function Participation({
  survey,
  value,
  onChange,
}: {
  survey: Draft;
  value?: string;
  onChange: (id?: string) => void;
}) {
  const t = useTranslation();

  const first = survey.fields?.[0];
  if (!first || first.participation || !canAskParticipation(first)) return null;
  return (
    <label className="participation-choice">
      <input
        type="checkbox"
        checked={value === first.id}
        onChange={(e) => onChange(e.currentTarget.checked ? first.id : undefined)}
      />
      {t("Use Q1 for participation instead of asking twice")}
    </label>
  );
}
