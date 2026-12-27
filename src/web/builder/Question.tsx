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
  AlignLeft,
  Calculator,
  CalendarClock,
  CalendarDays,
  Camera,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Compass,
  Copy,
  EyeOff,
  GitBranch,
  GripVertical,
  Hash,
  Link,
  ListFilter,
  ListOrdered,
  Mail,
  MapPin,
  Mic,
  Paperclip,
  Pencil,
  Pentagon,
  Percent,
  Phone,
  Plus,
  PlusSquare,
  Route,
  ScanBarcode,
  Search,
  Signature,
  SlidersHorizontal,
  SquareCheck,
  Star,
  StickyNote,
  Table2,
  TextCursorInput,
  ToggleLeft,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  automatic,
  dependsOn,
  device,
  type Field,
  fieldNames,
  grid,
  multipleOptions,
  numeric,
  types,
} from "../../builder";
import { ActionButton } from "../ActionTip";
import { Dropdown } from "../Dropdown";
import { useInterfaceLocale, useTranslation } from "../Language";
import { describe } from "./Logic";
import { Details, ImportList, sectionLabel } from "./Settings";

export const icons = {
  url: Link,
  integer: Hash,
  decimal: Hash,
  percentage: Percent,
  range: SlidersHorizontal,
  counter: PlusSquare,
  bearing: Compass,
  time: Clock,
  datetime: CalendarClock,
  geopoint: MapPin,
  geotrace: Route,
  geoshape: Pentagon,
  barcode: ScanBarcode,
  image: Camera,
  audio: Mic,
  video: Video,
  file: Paperclip,
  signature: Signature,
  drawing: Pencil,
  matrix: Table2,
  score: Star,
  rank: ListOrdered,
  acknowledge: CheckCheck,
  note: StickyNote,
  hidden: EyeOff,
  calculate: Calculator,
  text: TextCursorInput,
  long: AlignLeft,
  number: Hash,
  rating: Star,
  yesno: ToggleLeft,
  single: CircleDot,
  multiple: SquareCheck,
  dropdown: ListFilter,
  date: CalendarDays,
  email: Mail,
  phone: Phone,
};
export function FieldPicker({
  insert,
  disabled,
}: {
  insert: (kind: Field["kind"]) => void;
  disabled: boolean;
}) {
  const t = useTranslation();

  const [filter, setFilter] = useState("");

  const groups: Record<string, Field["kind"][]> = {
    Common: [
      "text",
      "long",
      "yesno",
      "single",
      "multiple",
      "dropdown",
      "number",
      "rating",
      "date",
      "email",
      "phone",
    ],
    "Numbers & scales": [
      "integer",
      "decimal",
      "percentage",
      "range",
      "counter",
      "rank",
      "matrix",
      "score",
    ],
    "Date & details": ["time", "datetime", "url"],
    "Survey logic": ["note", "acknowledge", "hidden", "calculate"],
  };
  const query = filter.trim().toLowerCase();
  const matches = Object.entries(groups)
    .map(([title, kinds]) => ({
      title,
      kinds: kinds.filter((k) =>
        [fieldNames[k], t(fieldNames[k]), k, title, t(title), k === "integer" ? "whole number" : ""]
          .join(" ")
          .toLowerCase()
          .includes(query),
      ),
    }))
    .filter((g) => g.kinds.length);
  return (
    <section className="picker">
      <div className="field-search">
        <Search />
        <input
          type="search"
          placeholder={t("Find a field")}
          aria-label={t("Find a field")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {!matches.length && <small>{t("No matching fields")}</small>}
      {matches.map(({ title, kinds }) => (
        <details key={title + (query ? "-filtered" : "")} open={!!query || title === "Common"}>
          <summary>
            {t(title)}
            <ChevronDown />
          </summary>
          {kinds.map((kind) => {
            const Icon = icons[kind];
            return (
              <button
                type="button"
                key={kind}
                disabled={disabled}
                title={t(fieldNames[kind])}
                onClick={() => insert(kind)}
              >
                <Icon />
                {t(fieldNames[kind])}
                <Plus className="picker-add" />
              </button>
            );
          })}
        </details>
      ))}
    </section>
  );
}
export function withType(f: Field, kind: Field["kind"]): Field {
  const noInput = automatic(kind) || kind === "note";
  return {
    ...f,
    kind,
    options: multipleOptions(kind) ? (f.options.length ? f.options : ["", ""]) : [],
    min: kind === "range" || kind === "percentage" || kind === "counter" ? 0 : undefined,
    max:
      kind === "rating" || kind === "score"
        ? 5
        : kind === "range"
          ? 10
          : kind === "percentage"
            ? 100
            : undefined,
    step: kind === "range" ? 1 : undefined,
    rows: grid(kind) ? (f.rows ?? ["", ""]) : undefined,
    spokenOptions: undefined,
    calculation: undefined,
    defaultValue: undefined,
    required: noInput ? false : f.required,
    requiredIf: noInput ? undefined : f.requiredIf,
    checks: undefined,
    other: undefined,
  };
}
export function Question({
  fields,
  outline,
  active,
  select,
  openLogic,
  focus,
  index,
  change,
  move,
  duplicate,
  remove,
}: {
  fields: Field[];
  outline: boolean;
  active?: boolean;
  select?: () => void;
  openLogic?: () => void;
  focus: () => void;
  index: number;
  change: (f: Field) => void;
  move: (from: number, to: number) => void;
  duplicate: () => void;
  remove: () => void;
}) {
  const t = useTranslation();

  const english = useInterfaceLocale() === "en-IN";
  const f = fields[index];
  if (!f) return null;
  const n = index + 1;
  const Icon = icons[f.kind];
  const set = (patch: Partial<Field>) => change({ ...f, ...patch });
  const referenced = fields.some((q) => q.id !== f.id && dependsOn(q, f.id));
  return (
    <section
      className="field-card"
      data-outline={outline}
      data-active={active}
      onFocus={select}
      id={`field-${f.id}`}
      aria-label={`${t("Question")} ${n}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-boli-question")) e.preventDefault();
      }}
      onDrop={(e) => {
        const from = e.dataTransfer.getData("application/x-boli-question");
        if (from) {
          e.preventDefault();
          move(Number(from), index);
        }
      }}
    >
      {sectionLabel(fields, index) && <small className="section-name">{f.section}</small>}
      <div className="field-bar">
        <ActionButton
          type="button"
          aria-label={`${t("Focus question")} ${n} · ${t("Drag to reorder")}`}
          onClick={focus}
          draggable="true"
          className="grip"
          title={t("Drag to reorder")}
          onDragStart={(e) => e.dataTransfer.setData("application/x-boli-question", String(index))}
        >
          <GripVertical />
          {String(n).padStart(2, "0")}
        </ActionButton>
        {outline ? (
          <button
            type="button"
            className="outline-row"
            onClick={focus}
            aria-label={`${t("Edit question")} ${n}`}
          >
            <Icon aria-label={t(fieldNames[f.kind])} />
            <span>{f.text || t("Untitled question")}</span>
            {f.required && <b title={t("Required")}>*</b>}
            {f.rules.length ||
            f.groups?.length ||
            f.sectionIf ||
            f.requiredIf ||
            f.routes?.length ? (
              <GitBranch aria-label={t("Conditional")} />
            ) : null}
          </button>
        ) : (
          <div className="kind-control">
            <Icon />
            {t(fieldNames[f.kind])}
            <ChevronDown />
            <Dropdown
              aria-label={`${t("Question type")} ${n}`}
              value={f.kind}
              onValueChange={(selectedValue) => change(withType(f, selectedValue as Field["kind"]))}
              options={[
                ...(device(f.kind)
                  ? [{ value: f.kind, label: t("Replace field"), disabled: true }]
                  : []),
                ...Object.entries(types).map(([value, name]) => ({ value, label: t(name) })),
              ]}
            />
          </div>
        )}
        <div className="field-tools">
          <ActionButton
            type="button"
            title={t("Move up")}
            aria-label={
              english ? `Move question ${n} up` : `${t("Move up")} · ${t("Question")} ${n}`
            }
            disabled={!index}
            onClick={() => move(index, index - 1)}
          >
            <ChevronUp />
          </ActionButton>
          <ActionButton
            type="button"
            title={t("Move down")}
            aria-label={
              english ? `Move question ${n} down` : `${t("Move down")} · ${t("Question")} ${n}`
            }
            disabled={n === fields.length}
            onClick={() => move(index, index + 1)}
          >
            <ChevronDown />
          </ActionButton>
          <ActionButton
            type="button"
            title={t("Duplicate question")}
            aria-label={`${t("Duplicate question")} ${n}`}
            disabled={fields.length === 10}
            onClick={duplicate}
          >
            <Copy />
          </ActionButton>
          <ActionButton
            type="button"
            title={
              referenced
                ? t("Remove dependent conditions before deleting this question")
                : t("Delete question")
            }
            aria-label={`${t("Delete question")} ${n}`}
            disabled={fields.length === 1 || referenced}
            onClick={remove}
          >
            <Trash2 />
          </ActionButton>
        </div>
      </div>
      {!outline && (
        <>
          <textarea
            rows={1}
            aria-label={`${t("Question")} ${n}`}
            dir="auto"
            value={f.text}
            placeholder={t("What should the agent ask?")}
            maxLength={400}
            onChange={(e) => set({ text: e.target.value })}
          />
          <Details field={f} fields={fields} set={set} />
          {multipleOptions(f.kind) && (
            <div className="options">
              {f.kind === "matrix" && <small>{t("Columns")}</small>}
              {f.options.map((v, i) => (
                <div className="row" key={String(i + 1)}>
                  <input
                    aria-label={`${t("Choice")} ${i + 1}`}
                    dir="auto"
                    value={v}
                    placeholder={`${t("Choice")} ${i + 1}`}
                    maxLength={80}
                    onChange={(e) => set({ options: f.options.with(i, e.target.value) })}
                  />
                  <ActionButton
                    className="icon"
                    type="button"
                    aria-label={`${t("Remove choice")} ${i + 1}`}
                    disabled={f.options.length <= 2}
                    onClick={() => set({ options: f.options.filter((_, j) => j !== i) })}
                  >
                    <X />
                  </ActionButton>
                </div>
              ))}
              <button
                className="plain"
                type="button"
                disabled={f.options.length === 10}
                onClick={() => set({ options: [...f.options, ""] })}
              >
                <Plus />
                {t("Add choice")}
              </button>
              <ImportList set={set} />
            </div>
          )}
          {numeric(f.kind) && !["calculate", "rating"].includes(f.kind) && (
            <div className="row limits">
              {(f.kind === "range"
                ? (["min", "max", "step"] as const)
                : (["min", "max"] as const)
              ).map((k) => (
                <label key={k}>
                  {k === "step" ? t("Step") : k === "min" ? t("Minimum") : t("Maximum")}
                  <input
                    type="number"
                    step="any"
                    placeholder={t("No limit")}
                    value={f[k] ?? ""}
                    onChange={(e) =>
                      set({ [k]: e.target.value ? Number(e.target.value) : undefined })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          {(f.kind === "rating" || f.kind === "score") && (
            <label className="limits">
              {t("Scale")}
              <Dropdown
                value={f.max}
                onValueChange={(selectedValue) => set({ max: Number(selectedValue) })}
                options={[
                  { value: 5, label: t("1 to 5") },
                  { value: 10, label: t("1 to 10") },
                ]}
              />
            </label>
          )}
          <div className="field-foot">
            <button
              type="button"
              className="plain edit-logic"
              aria-label={`${t("Logic for question")} ${n}`}
              onClick={openLogic}
            >
              <GitBranch />
              {t("Logic")}
              {f.rules.length || f.groups?.length
                ? ` · ${t("Ask if")} ${describe(f, fields, undefined, t)}`
                : ""}
              {f.routes?.length
                ? ` · ${f.routes.length} ${f.routes.length === 1 ? t("link") : t("links")}`
                : ""}
              {f.sectionIf
                ? ` · ${t("Section when")} ${describe(f.sectionIf, fields, undefined, t)}`
                : ""}
              {f.checks?.length ? t(" · Validation") : ""}
              {f.requiredIf ? t(" · Conditional requirement") : ""}
            </button>
            {!automatic(f.kind) && f.kind !== "note" && (
              <label>
                <input
                  type="checkbox"
                  checked={f.required}
                  onChange={(e) => set({ required: e.target.checked, requiredIf: undefined })}
                />
                {t("Required")}
              </label>
            )}
          </div>
        </>
      )}
    </section>
  );
}
