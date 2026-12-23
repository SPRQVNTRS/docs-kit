import type {
  TopologyCheckResult,
  TopologyCheckViolation,
  TopologyEdgeSpec,
  TopologyRoute,
  TopologySpec,
} from '../shared/types.js';

const DEFAULT_MAX_NODES = 6;
const DEFAULT_MIN_STEPS = 2;
const DEFAULT_MAX_STEPS = 4;
const DEFAULT_MAX_STEP_WORDS = 10;

const MOVE_TOKEN_RE = /^([xy])=(\w+)([+-][\d.]+)?$/;
const PORT_TOKEN_RE = /^(\w+)\.([tblr])(?:@([\d.]+))?(=)?$/;
const GUIDE_ENTRY_RE = /^(\w+)\.([tblrcm])$/;

function countStepWords(text: string): number {
  const cleaned = text.replace(/`/g, '').trim();
  if (cleaned.length === 0) {
    return 0;
  }

  let count = 0;
  for (const raw of cleaned.split(/\s+/)) {
    const stripped = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (stripped.length > 0) {
      count += 1;
    }
  }
  return count;
}

function expandEdgeRoutes(options: {
  edgeId: string;
  edgeSpec: TopologyEdgeSpec;
}): { label: string; tokens: TopologyRoute }[] {
  if (Array.isArray(options.edgeSpec)) {
    return [{ label: options.edgeId, tokens: options.edgeSpec }];
  }
  return [
    { label: `${options.edgeId}.wide`, tokens: options.edgeSpec.wide },
    { label: `${options.edgeId}.narrow`, tokens: options.edgeSpec.narrow },
  ];
}

export interface CheckTopologySpecOptions {
  spec: TopologySpec;
  nodeIds?: readonly string[];
  maxNodes?: number;
  minSteps?: number;
  maxSteps?: number;
  maxStepWords?: number;
}

export function checkTopologySpec(options: CheckTopologySpecOptions): TopologyCheckResult {
  const { spec } = options;
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  const minSteps = options.minSteps ?? DEFAULT_MIN_STEPS;
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const maxStepWords = options.maxStepWords ?? DEFAULT_MAX_STEP_WORDS;

  const violations: TopologyCheckViolation[] = [];
  const referencedNodes = new Set<string>();
  const guideMap = spec.guides ?? {};
  const edgeIds = new Set(Object.keys(spec.edges));

  for (const [guideName, entries] of Object.entries(guideMap)) {
    if (entries.length === 0) {
      violations.push({
        rule: 'invalid-token',
        message: `Guide "${guideName}" must contain at least one anchor`,
      });
      continue;
    }
    for (const entry of entries) {
      if (!GUIDE_ENTRY_RE.test(entry)) {
        violations.push({
          rule: 'invalid-token',
          message: `Guide "${guideName}" has invalid anchor token "${entry}"`,
        });
      }
    }
  }

  for (const [edgeId, edgeSpec] of Object.entries(spec.edges)) {
    const routes = expandEdgeRoutes({ edgeId, edgeSpec });
    for (const route of routes) {
      if (route.tokens.length < 2) {
        violations.push({
          rule: 'invalid-token',
          message: `Edge "${route.label}" must have at least 2 route tokens`,
        });
      }

      for (const token of route.tokens) {
        const moveMatch = MOVE_TOKEN_RE.exec(token);
        if (moveMatch && moveMatch[2]) {
          const guideName = moveMatch[2];
          if (!Object.hasOwn(guideMap, guideName)) {
            violations.push({
              rule: 'missing-guide',
              message: `Edge "${route.label}" references missing guide "${guideName}" in "${token}"`,
            });
          }
          continue;
        }

        const portMatch = PORT_TOKEN_RE.exec(token);
        if (portMatch && portMatch[1]) {
          referencedNodes.add(portMatch[1]);
          continue;
        }

        violations.push({
          rule: 'invalid-token',
          message: `Edge "${route.label}" has invalid route token "${token}"`,
        });
      }
    }
  }

  for (const flow of spec.flows ?? []) {
    if (flow.steps.length < minSteps) {
      violations.push({
        rule: 'min-steps',
        message: `Flow "${flow.name}" has ${flow.steps.length} steps (minimum ${minSteps})`,
      });
    }
    if (flow.steps.length > maxSteps) {
      violations.push({
        rule: 'max-steps',
        message: `Flow "${flow.name}" has ${flow.steps.length} steps (maximum ${maxSteps})`,
      });
    }

    for (let idx = 0; idx < flow.steps.length; idx += 1) {
      const step = flow.steps[idx];
      if (!step) {
        continue;
      }

      for (const nodeId of step.nodes) {
        referencedNodes.add(nodeId);
      }

      for (const rawEdge of step.e) {
        const edgeId = rawEdge.startsWith('-') ? rawEdge.slice(1) : rawEdge;
        if (!edgeIds.has(edgeId)) {
          violations.push({
            rule: 'missing-edge',
            message: `Flow "${flow.name}" step ${idx + 1} references missing edge "${rawEdge}"`,
          });
        }
      }

      const words = countStepWords(step.text);
      if (words > maxStepWords) {
        violations.push({
          rule: 'step-words',
          message: `Flow "${flow.name}" step ${idx + 1} has ${words} words (maximum ${maxStepWords})`,
        });
      }
    }
  }

  const nodeCount =
    options.nodeIds !== undefined ? new Set(options.nodeIds).size : referencedNodes.size;

  if (nodeCount > maxNodes) {
    violations.push({
      rule: 'max-nodes',
      message: `Topology has ${nodeCount} nodes (maximum ${maxNodes})`,
    });
  }

  return {
    ok: violations.length === 0,
    nodeCount,
    violations,
  };
}
