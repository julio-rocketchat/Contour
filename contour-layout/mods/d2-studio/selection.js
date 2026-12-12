import { selectedTree } from "./hierarchy.js";
import { patchNodes, patchEdge } from "./model.js";
import { edgeHandles, bendEdge } from "./geometry.js";

function pointEndpoint(node, point) {
  // A detached endpoint must not hide its former shape from obstacle routing.
  return { ...node, id: Symbol(node.id), anchor: true, width: 1, height: 1, x: point.x, y: point.y };
}

export function createMove(nodes, edges, nodeIds, edgeIds) {
  nodeIds = selectedTree(nodes,nodeIds);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const selected = new Set();
  const movedNodes = [];
  for (const node of nodes) {
    if (!node.anchor && nodeIds.has(node.id)) {
      selected.add(node.id);
      movedNodes.push({ node, x: node.x, y: node.y });
    }
  }
  const overrides = new Map(), movedEdges = [];
  for (const edge of edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    const picked = edgeIds.has(edge.id);
    const translateVia = !!edge.via && (picked || (selected.has(edge.source) && selected.has(edge.target)));
    if (!picked && !translateVia) continue;
    const detachSource = picked && !selected.has(edge.source);
    const detachTarget = picked && !selected.has(edge.target);
    const handles = detachSource || detachTarget ? edgeHandles(edge, source, target, nodes) : null;
    const sourcePoint = detachSource ? pointEndpoint(source, handles.source) : null;
    const targetPoint = detachTarget ? pointEndpoint(target, handles.target) : null;
    const override = picked ? { source, target } : null;
    if (override) overrides.set(edge.id, override);
    movedEdges.push({
      edge, source, target, sourcePoint, targetPoint, override,
      sourceOrigin: sourcePoint ? { x: sourcePoint.x, y: sourcePoint.y } : null,
      targetOrigin: targetPoint ? { x: targetPoint.x, y: targetPoint.y } : null,
      originalVia: edge.via,
      via: translateVia ? { x: edge.via.x, y: edge.via.y } : null,
      translatedVia: translateVia ? { x: edge.via.x, y: edge.via.y } : null,
      bend: edge.bend,
      bendHandle: edge.routing === "curved" && handles ? handles.bend : null,
      translatedHandle: edge.routing === "curved" && handles ? { x: handles.bend.x, y: handles.bend.y } : null,
    });
  }
  return { nodes: movedNodes, edges: movedEdges, allNodes: nodes, overrides, dx: 0, dy: 0 };
}

export function previewMove(plan, dx, dy) {
  if (dx === plan.dx && dy === plan.dy) return;
  const moving = dx !== 0 || dy !== 0;
  for (const item of plan.nodes) {
    item.node.x = item.x + dx;
    item.node.y = item.y + dy;
  }
  for (const item of plan.edges) {
    if (item.sourcePoint) {
      item.sourcePoint.x = item.sourceOrigin.x + dx;
      item.sourcePoint.y = item.sourceOrigin.y + dy;
    }
    if (item.targetPoint) {
      item.targetPoint.x = item.targetOrigin.x + dx;
      item.targetPoint.y = item.targetOrigin.y + dy;
    }
    if (item.override) {
      item.override.source = moving && item.sourcePoint ? item.sourcePoint : item.source;
      item.override.target = moving && item.targetPoint ? item.targetPoint : item.target;
    }
    if (item.via) {
      item.translatedVia.x = item.via.x + dx;
      item.translatedVia.y = item.via.y + dy;
      item.edge.via = moving ? item.translatedVia : item.originalVia;
    }
    if (item.bendHandle) {
      item.translatedHandle.x = item.bendHandle.x + dx;
      item.translatedHandle.y = item.bendHandle.y + dy;
      item.edge.bend = moving ? bendEdge(item.edge, item.override.source, item.override.target,
        item.translatedHandle, plan.allNodes).bend : item.bend;
    }
  }
  plan.dx = dx;
  plan.dy = dy;
}

export function moveSource(source, plan) {
  const { dx, dy } = plan;
  if (dx === 0 && dy === 0) return source;
  const roundedNodes = new Map();
  const updates = [];
  for (const item of plan.nodes) {
    const x = Math.round(item.x + dx), y = Math.round(item.y + dy);
    roundedNodes.set(item.node.id, { ...item.node, x, y });
    updates.push([item.node.id, { x, y, width: item.node.width, height: item.node.height }]);
  }
  if (updates.length) source = patchNodes(source, updates);
  const allNodes = plan.allNodes.map(node => roundedNodes.get(node.id) ?? node);
  for (const item of plan.edges) {
    const changes = {};
    let sourceNode = roundedNodes.get(item.source.id) ?? item.source;
    let targetNode = roundedNodes.get(item.target.id) ?? item.target;
    if (item.sourcePoint) {
      changes.sourcePoint = { x: Math.round(item.sourceOrigin.x + dx), y: Math.round(item.sourceOrigin.y + dy) };
      changes.sourcePort = null;
      sourceNode = { ...item.sourcePoint, ...changes.sourcePoint };
    }
    if (item.targetPoint) {
      changes.targetPoint = { x: Math.round(item.targetOrigin.x + dx), y: Math.round(item.targetOrigin.y + dy) };
      changes.targetPort = null;
      targetNode = { ...item.targetPoint, ...changes.targetPoint };
    }
    if (item.via) changes.via = { x: Math.round(item.via.x + dx), y: Math.round(item.via.y + dy) };
    if (item.bendHandle) {
      const handle = { x: item.bendHandle.x + dx, y: item.bendHandle.y + dy };
      changes.bend = bendEdge(item.edge, sourceNode, targetNode, handle, allNodes).bend;
    }
    if (Object.keys(changes).length) source = patchEdge(source, item.edge.id, changes);
  }
  return source;
}
