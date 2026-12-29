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

import { createRoot } from "react-dom/client";
import { blank, type Form } from "../../src/builder";
import { Assist } from "../../src/web/builder/Assist";

const form: Form = { title: "Water", language: "English", fields: [blank("Where?", "q1")] };
const root = document.getElementById("root");
if (!root) throw new Error("Missing root");
createRoot(root).render(
  <Assist
    form={form}
    initialMode={location.hash === "#draft" ? "draft" : "auto"}
    open
    expanded={false}
    remote="Test model"
    close={() => {}}
    apply={(draft) => {
      document.title = draft.title;
    }}
    generate={async ({ prompt }) => ({ ...form, title: prompt })}
    chat={async ({ messages, includeAnswers }) => {
      const title = messages[0]?.content ?? "";
      root.dataset.sharing = String(includeAnswers);
      if (title === "Explain") return { content: "Explanation" };
      return { content: "Review", proposal: { draft: { ...form, title } } };
    }}
  />,
);
