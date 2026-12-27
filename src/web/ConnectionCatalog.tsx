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

import { AudioLines, Cpu } from "lucide-react";
import { type ModelCatalog, type ModelProfile, voiceOptions } from "../model-tasks";
import { useTranslation } from "./Language";

// These use separate Sarvam endpoints and are never discovered via /v2/models.
const voiceModels = [
  { id: "saaras:v4", label: "Speech recognition" },
  ...voiceOptions.speak.map((id) => ({ id, label: "Audio" })),
  { id: "mayura:v1", label: "Translation" },
  { id: voiceOptions.translate[1], label: "Translation" },
];

export function nonChatModels(
  provider: ModelProfile["provider"],
  catalog?: Partial<ModelCatalog>,
): { id: string; label: string; voice?: boolean }[] {
  const other = catalog?.other ?? [];
  return provider === "sarvam"
    ? [...other, ...voiceModels.map((entry) => ({ ...entry, voice: true }))]
    : other;
}

export function ConnectionCatalog({
  provider,
  connection,
  catalog,
  selected,
  onSelect,
  busy,
}: {
  provider: ModelProfile["provider"];
  connection: string;
  catalog: Partial<ModelCatalog>;
  selected?: string;
  onSelect: (model: string) => void;
  busy?: boolean;
}) {
  const t = useTranslation();
  const sarvam = provider === "sarvam";
  if (!catalog.models || (!catalog.models.length && !catalog.other?.length && !sarvam)) return null;
  const unsupported = new Set(nonChatModels(provider, catalog).map((entry) => entry.id));
  const chat = catalog.models.filter((id) => !unsupported.has(id));
  return (
    <details open className="connection-catalog">
      <summary>
        {t("Available models")}
        {chat.length > 0 && (
          <small>
            {" "}
            · {chat.length} {t("chat models")}
          </small>
        )}
      </summary>
      <div>
        {(chat.length > 0 || !!catalog.other?.length) && (
          <section>
            <h3>
              <Cpu />
              {sarvam
                ? "Sarvam Token Factory"
                : provider === "anthropic"
                  ? "Anthropic"
                  : t("Custom endpoint")}
            </h3>
            {chat.length > 0 && <p>{t("Choose an assistant model")}</p>}
            <ul>
              {chat.map((id) => (
                <li key={id} className="catalog-choice">
                  <label>
                    <input
                      type="radio"
                      name="assistant-default"
                      value={id}
                      checked={selected === id}
                      disabled={busy}
                      onChange={() => onSelect(id)}
                      aria-label={`${t("Assistant default")} · ${id} · ${connection}`}
                    />
                    <bdi>{id}</bdi>
                    {catalog.provisioned?.includes(id) && <small>{t("Provisioned access")}</small>}
                    {selected === id && <small>{t("Default")}</small>}
                  </label>
                </li>
              ))}
              {catalog.other?.map(({ id, label }) => (
                <li key={id}>
                  <bdi>{id}</bdi>
                  <small>{t(label)}</small>
                </li>
              ))}
            </ul>
          </section>
        )}
        {sarvam && (
          <section>
            <h3>
              <AudioLines />
              Boli · {t("Voice and translation")}
            </h3>
            <ul>
              {voiceModels.map(({ id, label }) => (
                <li key={id}>
                  <bdi>{id}</bdi>
                  <small>{t(label)}</small>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </details>
  );
}
