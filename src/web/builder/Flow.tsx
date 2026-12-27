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

import { useTranslation } from "../Language";
import "@xyflow/react/dist/style.css";
import {
  Background,
  BaseEdge,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import { Flag, GitBranch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { choices, type Field, fieldNames, inbound, makeRule } from "../../builder";
import { describe } from "./Logic";
import { icons } from "./Question";

type Card = Node<{ field?: Field; index: number; active: boolean; ports: string[] }, "card">;
function Step({ data: { field: f, index, active, ports } }: NodeProps<Card>) {
  const t = useTranslation();

  const Icon = f ? icons[f.kind] : Flag;
  return (
    <div className="flow-step" data-active={active}>
      {index > 0 && <Handle type="target" position={Position.Top} id="in" />}
      {index > 0 && <Handle type="target" position={Position.Right} id="jump" />}
      <span>
        <Icon />
        {f ? `Q${index + 1} · ${t(fieldNames[f.kind])}` : t("End survey")}
        {f && !!inbound(f).length && <GitBranch />}
      </span>
      {f && (
        <>
          <strong>{f.text || t("Untitled question")}</strong>
          {ports.map((label, i) => (
            <div className="answer-port" key={String(i + 1)}>
              <small>{f.kind === "yesno" ? t(label) : label}</small>
              <Handle
                type="source"
                id={String(i)}
                position={Position.Right}
                title={`${t("Link")} ${f.kind === "yesno" ? t(label) : label}`}
              />
            </div>
          ))}
          {!ports.length && (
            <div className="answer-port">
              <small>{t("Link an answer")}</small>
              <Handle type="source" position={Position.Right} id="answer" />
            </div>
          )}
          <Handle type="source" id="bypass" position={Position.Right} isConnectable={false} />
          <Handle type="source" position={Position.Bottom} id="next" title={t("Otherwise")} />
          <Handle type="source" position={Position.Left} id="rule" isConnectable={false} />
          <Handle type="target" position={Position.Left} id="condition" isConnectable={false} />
        </>
      )}
    </div>
  );
}
function Arc({
  id,
  sourceX: x,
  sourceY: y,
  targetX: tx,
  targetY: ty,
  label,
  style,
  markerEnd,
  data,
}: EdgeProps) {
  const side = data?.left ? -1 : 1;
  const offset = side * (102 + Number(data?.lane ?? 0) * 45);
  const path = `M${x} ${y} C${x + offset} ${y},${tx + offset} ${ty},${tx} ${ty}`;
  return (
    <>
      <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        <div
          className="edge-note"
          title={String(label)}
          style={{
            transform: `translate(-50%,-50%) translate(${(x + tx) / 2 + offset * 0.75}px,${(y + ty) / 2}px)`,
          }}
        >
          {label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
const nodeTypes = { card: Step },
  edgeTypes = { arc: Arc };
export default function Flow({
  fields,
  edit,
  selected,
  select,
}: {
  fields: Field[];
  edit: (index: number, f: Field) => void;
  selected: string;
  select: (id: string) => void;
}) {
  const t = useTranslation();

  const map = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState<ReactFlowInstance<Card, Edge>>();
  const [message, setMessage] = useState("");
  const current = fields.find((f) => f.id === selected) ?? fields[0];
  let y = 0;
  const nodes: Card[] = fields.map((f, index) => {
    const ports = ["yesno", "single", "dropdown", "multiple"].includes(f.kind) ? choices(f) : [];
    const node: Card = {
      id: f.id,
      type: "card",
      initialWidth: 244,
      initialHeight: 115 + Math.max(1, ports.length) * 24,
      position: { x: 0, y },
      data: { field: f, index, active: f === current, ports },
    };
    y += 169 + Math.max(1, ports.length) * 24;
    return node;
  });
  nodes.push({
    id: "@end",
    initialWidth: 244,
    initialHeight: 44,
    type: "card",
    position: { x: 0, y },
    data: { index: fields.length, active: false, ports: [] },
  });
  const lastSize = useRef("");
  const top = nodes.find((n) => n.id === selected)?.position.y ?? 0;
  const bottom = (nodes.find((n) => n.position.y > top)?.position.y ?? top + 200) - 54;
  useEffect(() => {
    const el = map.current;
    if (!canvas || !el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const size = `${width}x${height}`;
      if (lastSize.current === size) {
        // Preserve manual zoom and pan when switching between visible questions.
        const view = canvas.getViewport();
        if (
          view.y + top * view.zoom < 0 ||
          view.y + bottom * view.zoom > height ||
          view.x + 244 * view.zoom < 0 ||
          view.x > width
        )
          void canvas.setCenter(122, (top + bottom) / 2, { zoom: view.zoom });
        return;
      }
      lastSize.current = size;
      const zoom = Math.min(0.93, width / 455);
      const pad = width < 500 ? 24 : 42;
      const y =
        bottom * zoom + pad > height
          ? Math.min(pad, height / 2 - (zoom * (top + bottom)) / 2)
          : pad;
      void canvas.setViewport({ x: (width - 244 * zoom) / 2, y, zoom });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvas, top, bottom]);
  const edges: Edge[] = [];
  for (const [i, f] of fields.entries()) {
    const next = fields[i + 1]?.id ?? "@end";
    const routes = f.routes ?? [];
    const fallback = routes.find((r) => !r.rules.length && !r.groups?.length);
    const color = "#969fab";
    edges.push({
      id: `${f.id}:next`,
      source: f.id,
      sourceHandle: fallback && fallback.to !== next ? "bypass" : "next",
      target: fallback?.to ?? next,
      targetHandle: fallback && fallback.to !== next ? "jump" : "in",
      data: { lane: routes.length },
      type: fallback && fallback.to !== next ? "arc" : "straight",
      label: routes.length ? t("Otherwise") : undefined,
      markerEnd: { type: MarkerType.ArrowClosed, color },
      style: { stroke: color, strokeWidth: 1.4 },
    });
    routes.forEach((r, j) => {
      if (r === fallback) return;
      const first = r.rules[0];
      const port =
        first?.source === f.id && first.op === "equals"
          ? (nodes[i]?.data.ports.indexOf(first.value) ?? -1)
          : -1;
      const stroke = first?.value === "No" ? "#a55934" : "#14735d";
      edges.push({
        id: `${f.id}:link:${j}`,
        source: f.id,
        target: r.to,
        sourceHandle: port >= 0 ? String(port) : nodes[i]?.data.ports.length ? "0" : "answer",
        targetHandle: "jump",
        type: "arc",
        label:
          port >= 0 && r.rules.length === 1 && !r.groups?.length
            ? f.kind === "yesno" && first
              ? t(first.value)
              : first?.value
            : describe(r, fields, f.id, t),
        data: { lane: j },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        style: { stroke, strokeWidth: 1.8 },
      });
    });
    for (const [j, source] of [...new Set(inbound(f).map((r) => r.source))].entries()) {
      const stroke = "#7479ae";
      edges.push({
        id: `${f.id}:ask:${source}`,
        source,
        target: f.id,
        sourceHandle: "rule",
        targetHandle: "condition",
        type: "arc",
        label: [
          f.rules.length || f.groups?.length
            ? `${t("Ask if")} ${describe(f, fields, undefined, t)}`
            : "",
          f.sectionIf ? `${t("Section when")} ${describe(f.sectionIf, fields, undefined, t)}` : "",
          f.requiredIf
            ? `${t("Required when")} ${describe(f.requiredIf, fields, undefined, t)}`
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
        data: { lane: j, left: true },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        style: { stroke, strokeDasharray: "4 3", strokeWidth: 1.5 },
      });
    }
  }
  if (!current) return null;
  return (
    <div ref={map} className="flow-map">
      <ReactFlow
        ariaLabelConfig={{
          "controls.ariaLabel": t("Flow controls"),
          "controls.zoomIn.ariaLabel": t("Zoom in"),
          "controls.zoomOut.ariaLabel": t("Zoom out"),
          "controls.fitView.ariaLabel": t("Fit view"),
          "handle.ariaLabel": t("Connection"),
          "node.a11yDescription.default": t("Select a question to edit it."),
          "edge.a11yDescription.default": t("Select a link to edit it."),
        }}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable
        elementsSelectable={false}
        deleteKeyCode={null}
        onInit={(instance) => setCanvas(instance)}
        minZoom={0.2}
        maxZoom={1.6}
        panOnScroll
        onNodeClick={(_, node) => {
          if (node.id !== "@end") {
            select(node.id);
            setMessage("");
          }
        }}
        onEdgeClick={(_, e) => {
          select(e.sourceHandle === "rule" ? e.target : e.source);
          setMessage("");
        }}
        onConnect={({ source, sourceHandle, target }) => {
          const i = fields.findIndex((f) => f.id === source),
            f = fields[i];
          if (!f || (target !== "@end" && fields.findIndex((q) => q.id === target) <= i))
            return setMessage("Choose a later question or the end of the survey.");
          const routes = f.routes ?? [];
          const fallback = routes.findIndex((r) => !r.rules.length && !r.groups?.length);
          const otherwise = sourceHandle === "next";

          const option = nodes[i]?.data.ports[Number(sourceHandle)];
          const route = {
            to: target,
            match: "all" as const,
            rules: otherwise ? [] : [option ? { ...makeRule(f), value: option } : makeRule(f)],
          };
          const existing = otherwise
            ? fallback
            : option
              ? routes.findIndex(
                  (r) =>
                    r.rules.length === 1 &&
                    !r.groups?.length &&
                    r.rules[0]?.source === source &&
                    r.rules[0].op === "equals" &&
                    r.rules[0].value === option,
                )
              : -1;
          if (routes.length >= 10 && existing < 0)
            return setMessage("This question already has ten links.");
          edit(i, {
            ...f,
            routes:
              existing >= 0
                ? routes.with(existing, route)
                : routes.toSpliced(
                    !otherwise && fallback >= 0 ? fallback : routes.length,
                    0,
                    route,
                  ),
          });
          select(f.id);
          setMessage("");
        }}
      >
        <Background gap={18} size={1.15} color="light-dark(#d9dee4, #383c40)" />
        <Controls showInteractive={false} />
      </ReactFlow>
      {message && <p role="alert">{t(message)}</p>}
    </div>
  );
}
