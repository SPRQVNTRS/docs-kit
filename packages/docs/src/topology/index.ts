import type {
  TopologyEdgeSpec,
  TopologyRoute,
  TopologySpec,
  TopologyStep,
} from '../shared/types.js';

export type {
  TopologyEdgeSpec,
  TopologyFlow,
  TopologyRoute,
  TopologySpec,
  TopologyStep,
  TopologyTone,
} from '../shared/types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_STEP_MS = 3200;
const DEFAULT_LANE_PX = 12;

type Point = readonly [number, number];
type StepVisualState = 'on' | 'past' | 'now' | 'next';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EdgeRecord {
  g: SVGGElement;
  base: SVGPathElement;
  live: SVGPathElement;
  halo: SVGPathElement;
  pip: SVGPathElement;
  tip: SVGPathElement;
  pts: Point[];
  back: boolean;
}

interface WordRecord {
  id: string;
  el: HTMLSpanElement;
}

function makeSvgElement<K extends keyof SVGElementTagNameMap>(options: {
  tag: K;
  className: string;
  parent: Element;
}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, options.tag);
  el.setAttribute('class', options.className);
  options.parent.append(el);
  return el;
}

function resolveSpec(figure: HTMLElement, explicitSpec?: TopologySpec): TopologySpec {
  if (explicitSpec) {
    return explicitSpec;
  }

  const script = figure.querySelector<HTMLScriptElement>('script[type="application/json"]');
  const rawText = script?.textContent?.trim();
  if (!rawText) {
    throw new Error(
      'topology: missing JSON spec (<script type="application/json">) or explicitSpec',
    );
  }

  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null || !('edges' in parsed)) {
    throw new Error('topology: invalid JSON spec (expected object with "edges")');
  }

  return parsed as TopologySpec;
}

function sideOf(box: Box, side: string): number {
  switch (side) {
    case 'l':
      return box.x;
    case 'r':
      return box.x + box.w;
    case 't':
      return box.y;
    case 'b':
      return box.y + box.h;
    case 'c':
      return box.x + box.w / 2;
    default:
      return box.y + box.h / 2;
  }
}

function lengthOf(pts: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (!prev || !curr) {
      continue;
    }
    total += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
  }
  return total;
}

function pointAt(pts: readonly Point[], part: number): Point {
  const first = pts[0];
  if (!first) {
    return [0, 0];
  }
  if (pts.length === 1) {
    return first;
  }

  let left = lengthOf(pts) * part;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (!prev || !curr) {
      continue;
    }
    const segLen = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    if (left <= segLen || i === pts.length - 1) {
      const k = segLen > 0 ? Math.min(1, left / segLen) : 0;
      return [prev[0] + (curr[0] - prev[0]) * k, prev[1] + (curr[1] - prev[1]) * k];
    }
    left -= segLen;
  }

  return first;
}

function formatPoint(pt: Point): string {
  return `${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`;
}

function drawRoundedPath(pts: readonly Point[], radius = 9): string {
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) {
    return '';
  }

  let d = `M${formatPoint(first)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    if (!a || !b || !c) {
      continue;
    }

    const la = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (la === 0 || lc === 0) {
      continue;
    }

    const k = Math.min(radius, la / 2, lc / 2);
    const inX = (b[0] + ((a[0] - b[0]) * k) / la).toFixed(1);
    const inY = (b[1] + ((a[1] - b[1]) * k) / la).toFixed(1);
    const outX = (b[0] + ((c[0] - b[0]) * k) / lc).toFixed(1);
    const outY = (b[1] + ((c[1] - b[1]) * k) / lc).toFixed(1);
    d += `L${inX} ${inY}Q${formatPoint(b)} ${outX} ${outY}`;
  }

  return `${d}L${formatPoint(last)}`;
}

function parseStepDurationMs(figure: HTMLElement): number {
  const raw = getComputedStyle(figure).getPropertyValue('--dk-step-dur').trim();
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_STEP_MS;
  }
  if (raw.endsWith('s') && !raw.endsWith('ms')) {
    return parsed * 1000;
  }
  return parsed;
}

function resolveRouteForLayout(options: {
  edgeSpec: TopologyEdgeSpec;
  layout: string;
}): TopologyRoute {
  if (Array.isArray(options.edgeSpec)) {
    return options.edgeSpec;
  }
  if (options.layout === 'narrow') {
    return options.edgeSpec.narrow;
  }
  return options.edgeSpec.wide;
}

function extractEdgePorts(edgeSpec: TopologyEdgeSpec): string[] {
  const tokens = Array.isArray(edgeSpec) ? edgeSpec : edgeSpec.wide;
  const nodeNames: string[] = [];
  for (const token of tokens) {
    if (/^[xy]=/.test(token)) {
      continue;
    }
    const nodeName = token.split('.')[0];
    if (nodeName) {
      nodeNames.push(nodeName);
    }
  }
  return nodeNames;
}

function aimEdge(options: { edge: EdgeRecord; back: boolean }): void {
  const { edge, back } = options;
  edge.back = back;

  if (edge.pts.length < 2) {
    return;
  }

  const pts = back ? edge.pts.toReversed() : edge.pts;
  const d = drawRoundedPath(pts);

  edge.base.setAttribute('d', d);
  edge.live.setAttribute('d', d);
  edge.halo.setAttribute('d', d);
  edge.pip.setAttribute('d', d);
  edge.halo.setAttribute('pathLength', '100');
  edge.pip.setAttribute('pathLength', '100');

  const duration = Math.min(4, Math.max(1.1, lengthOf(pts) / 95)).toFixed(2);
  edge.g.style.setProperty('--pip-dur', `${duration}s`);

  const tailStart = pts[pts.length - 2];
  const tailEnd = pts[pts.length - 1];
  if (!tailStart || !tailEnd) {
    return;
  }

  const segLen = Math.hypot(tailEnd[0] - tailStart[0], tailEnd[1] - tailStart[1]) || 1;
  const ux = (tailEnd[0] - tailStart[0]) / segLen;
  const uy = (tailEnd[1] - tailStart[1]) / segLen;
  const leftX = tailEnd[0] - ux * 9 - uy * 5;
  const leftY = tailEnd[1] - uy * 9 + ux * 5;
  const rightX = tailEnd[0] - ux * 9 + uy * 5;
  const rightY = tailEnd[1] - uy * 9 - ux * 5;

  edge.tip.setAttribute(
    'd',
    `M${tailEnd[0]} ${tailEnd[1]}L${leftX} ${leftY}L${rightX} ${rightY}Z`,
  );
}

export function mountTopology(figure: HTMLElement, explicitSpec?: TopologySpec): () => void {
  const spec = resolveSpec(figure, explicitSpec);
  const grid = figure.querySelector<HTMLElement>('[data-topo]');
  if (!grid) {
    throw new Error('topology: missing [data-topo] grid element inside figure');
  }

  const nodes = new Map<string, HTMLElement>();
  for (const el of grid.querySelectorAll<HTMLElement>('[data-n]')) {
    const name = el.dataset['n'];
    if (name) {
      nodes.set(name, el);
    }
  }

  const chips = [...figure.querySelectorAll<HTMLElement>('[data-flow]')];
  const lists = [...figure.querySelectorAll<HTMLElement>('.dk-flow')];
  const play = figure.querySelector<HTMLElement>('.dk-play');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const flows = spec.flows ?? [];
  const hasFlows = flows.length > 0;

  grid.toggleAttribute('data-flowing', hasFlows);

  const lines = makeSvgElement({ tag: 'svg', className: 'dk-topo-lines', parent: grid });
  lines.setAttribute('aria-hidden', 'true');

  const edges = new Map<string, EdgeRecord>();
  for (const id of Object.keys(spec.edges)) {
    const g = makeSvgElement({ tag: 'g', className: 'dk-edge', parent: lines });
    const base = makeSvgElement({ tag: 'path', className: 'dk-edge-base', parent: g });
    const live = makeSvgElement({ tag: 'path', className: 'dk-edge-live', parent: g });
    const halo = makeSvgElement({ tag: 'path', className: 'dk-edge-halo', parent: g });
    const pip = makeSvgElement({ tag: 'path', className: 'dk-edge-pip', parent: g });
    const tip = makeSvgElement({ tag: 'path', className: 'dk-edge-tip', parent: g });
    edges.set(id, { g, base, live, halo, pip, tip, pts: [], back: false });
  }

  const words: WordRecord[] = [];
  for (const [id, text] of Object.entries(spec.words ?? {})) {
    const el = document.createElement('span');
    el.className = 'dk-edge-word';
    el.textContent = text;
    grid.append(el);
    words.push({ id, el });
  }

  let flow = hasFlows ? 0 : -1;
  let step = -1;
  let playing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;

  const boxOf = (name: string): Box => {
    const el = nodes.get(name) ?? grid.querySelector<HTMLElement>(`[data-z="${name}"]`);
    if (!el) {
      throw new Error(`topology: no node ${name}`);
    }
    const gridRect = grid.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    return {
      x: elRect.x - gridRect.x,
      y: elRect.y - gridRect.y,
      w: elRect.width,
      h: elRect.height,
    };
  };

  const computeRoute = (options: { tokens: readonly string[]; lane: number }): Point[] => {
    const out: Point[] = [];

    for (let i = 0; i < options.tokens.length; i += 1) {
      const token = options.tokens[i];
      if (!token) {
        continue;
      }

      const move = /^([xy])=(\w+)([+-][\d.]+)?$/.exec(token);
      if (move && move[1] && move[2]) {
        const guide = spec.guides?.[move[2]];
        if (!guide || guide.length === 0) {
          throw new Error(`topology: no guide ${move[2]}`);
        }
        const prev = out[out.length - 1];
        if (!prev) {
          throw new Error(`topology: move token "${token}" cannot start a route`);
        }

        let sum = 0;
        for (const entry of guide) {
          const [nodeName, sideChar] = entry.split('.');
          if (!nodeName || !sideChar) {
            throw new Error(`topology: bad guide entry ${entry}`);
          }
          sum += sideOf(boxOf(nodeName), sideChar);
        }

        const offset = Number(move[3] ?? 0) * options.lane;
        const at = sum / guide.length + offset;
        out.push(move[1] === 'x' ? [at, prev[1]] : [prev[0], at]);
        continue;
      }

      const port = /^(\w+)\.([tblr])(?:@([\d.]+))?(=)?$/.exec(token);
      if (!port || !port[1] || !port[2]) {
        throw new Error(`topology: bad token ${token}`);
      }

      const box = boxOf(port[1]);
      const sideChar = port[2];
      const upright = sideChar === 't' || sideChar === 'b';
      const part = Number(port[3] ?? 0.5);
      let x = upright ? box.x + box.w * part : sideOf(box, sideChar);
      let y = upright ? sideOf(box, sideChar) : box.y + box.h * part;

      const prev = out[out.length - 1];
      if (i > 0 && prev) {
        if (port[4]) {
          if (upright) {
            x = prev[0];
          }
          if (!upright) {
            y = prev[1];
          }
        }
        if (upright && Math.abs(x - prev[0]) > 0.5) {
          out.push([x, prev[1]]);
        }
        if (!upright && Math.abs(y - prev[1]) > 0.5) {
          out.push([prev[0], y]);
        }
      }

      out.push([x, y]);
    }

    const filtered: Point[] = [];
    for (const pt of out) {
      const prev = filtered[filtered.length - 1];
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.5) {
        filtered.push(pt);
      }
    }
    return filtered;
  };

  const measure = (): void => {
    const css = getComputedStyle(grid);
    const layout = css.getPropertyValue('--topo-layout').trim() || 'wide';
    const lane = Number.parseFloat(css.getPropertyValue('--lane')) || DEFAULT_LANE_PX;

    for (const [id, edge] of edges) {
      const edgeSpec = spec.edges[id];
      if (!edgeSpec) {
        continue;
      }
      const tokens = resolveRouteForLayout({ edgeSpec, layout });
      edge.pts = computeRoute({ tokens, lane });
      aimEdge({ edge, back: edge.back });
    }

    for (const word of words) {
      const edge = edges.get(word.id);
      if (!edge || edge.pts.length < 2) {
        continue;
      }
      const [x, y] = pointAt(edge.pts, 0.5);
      word.el.style.left = `${x}px`;
      word.el.style.top = `${y}px`;
      const startPt = edge.pts[0];
      const nextPt = edge.pts[1];
      if (startPt && nextPt) {
        const isUpright = Math.abs(nextPt[1] - startPt[1]) > Math.abs(nextPt[0] - startPt[0]);
        word.el.toggleAttribute('data-upright', isUpright);
      }
    }
  };

  const stateOf = (index: number): StepVisualState => {
    if (step < 0) {
      return 'on';
    }
    if (index < step) {
      return 'past';
    }
    if (index === step) {
      return 'now';
    }
    return 'next';
  };

  const currentFlowSteps = (): readonly TopologyStep[] => {
    if (flow < 0) {
      return [{ e: Object.keys(spec.edges), nodes: [], text: '' }];
    }
    return flows[flow]?.steps ?? [];
  };

  const paint = (): void => {
    const steps = currentFlowSteps();

    for (const edge of edges.values()) {
      edge.g.removeAttribute('data-state');
    }

    if (flow >= 0) {
      for (const s of steps) {
        for (const rawName of s.e) {
          const edgeId = rawName.startsWith('-') ? rawName.slice(1) : rawName;
          const edge = edges.get(edgeId);
          if (edge) {
            edge.g.dataset['state'] = 'next';
          }
        }
      }
    }

    for (const el of nodes.values()) {
      el.removeAttribute('data-on');
    }

    for (let i = 0; i < steps.length; i += 1) {
      const s = steps[i];
      if (!s) {
        continue;
      }
      const st = stateOf(i);
      if (st === 'next') {
        continue;
      }

      for (const rawName of s.e) {
        const back = rawName.startsWith('-');
        const edgeId = back ? rawName.slice(1) : rawName;
        const edge = edges.get(edgeId);
        if (!edge) {
          continue;
        }
        aimEdge({ edge, back });
        edge.g.dataset['state'] = st;
        edge.g.dataset['tone'] = s.tone ?? spec.tones?.[edgeId] ?? 'work';
      }

      if (st !== 'past' && flow >= 0) {
        for (const nodeName of s.nodes) {
          const el = nodes.get(nodeName);
          if (!el) {
            continue;
          }
          el.dataset['on'] = '';
          el.dataset['tone'] = s.tone ?? 'work';
        }
      }
    }

    for (let i = 0; i < chips.length; i += 1) {
      chips[i]?.setAttribute('aria-pressed', String(i === flow));
    }

    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      if (!list) {
        continue;
      }
      list.toggleAttribute('data-on', i === flow);
      const buttons = [...list.querySelectorAll<HTMLElement>('.dk-flow-step')];
      for (let n = 0; n < buttons.length; n += 1) {
        const btn = buttons[n];
        if (!btn) {
          continue;
        }
        btn.dataset['state'] = stateOf(n);
        const isCurrent = i === flow && n === step;
        if (isCurrent) {
          btn.setAttribute('aria-current', 'step');
          continue;
        }
        btn.removeAttribute('aria-current');
      }
    }

    if (play) {
      play.dataset['now'] = figure.hasAttribute('data-paused') ? 'play' : 'pause';
    }
  };

  const clearTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const isLastStep = (): boolean => {
    const activeSteps = flows[flow]?.steps ?? [];
    return step + 1 >= activeSteps.length;
  };

  const scheduleNext = (): void => {
    clearTimer();
    if (!playing) {
      return;
    }
    timer = setTimeout(() => {
      step += 1;
      if (isLastStep()) {
        playing = false;
      }
      paint();
      scheduleNext();
    }, parseStepDurationMs(figure));
  };

  const isStill = (): boolean => calm.matches || document.documentElement.hasAttribute('data-calm');

  const settle = (): void => {
    if (!isStill()) {
      return;
    }
    playing = false;
    clearTimer();
    figure.removeAttribute('data-paused');
    step = -1;
    paint();
  };

  const openFlow = (options: { flowIndex: number; fromStep: number }): void => {
    flow = options.flowIndex;
    const still = isStill();
    step = still ? -1 : options.fromStep;
    playing = !still;
    figure.removeAttribute('data-paused');
    measure();
    paint();
    scheduleNext();
  };

  const setNear = (options: { nodeName: string; active: boolean }): void => {
    for (const [id, edge] of edges) {
      const edgeSpec = spec.edges[id];
      if (!edgeSpec) {
        continue;
      }
      if (extractEdgePorts(edgeSpec).includes(options.nodeName)) {
        edge.g.toggleAttribute('data-near', options.active);
      }
    }
  };

  const listenerController = new AbortController();
  const listenerOpts = { signal: listenerController.signal };

  document.addEventListener('dk-motion', settle, listenerOpts);
  calm.addEventListener('change', settle, listenerOpts);

  for (let i = 0; i < chips.length; i += 1) {
    const chip = chips[i];
    if (!chip) {
      continue;
    }
    chip.addEventListener(
      'click',
      () => {
        started = true;
        openFlow({ flowIndex: i, fromStep: 0 });
      },
      listenerOpts,
    );
  }

  for (const list of lists) {
    const buttons = [...list.querySelectorAll<HTMLElement>('.dk-flow-step')];
    for (let n = 0; n < buttons.length; n += 1) {
      const btn = buttons[n];
      if (!btn) {
        continue;
      }
      btn.addEventListener(
        'click',
        () => {
          started = true;
          step = n;
          playing = false;
          figure.removeAttribute('data-paused');
          clearTimer();
          paint();
        },
        listenerOpts,
      );
    }
  }

  play?.addEventListener(
    'click',
    () => {
      started = true;
      if (!figure.hasAttribute('data-paused')) {
        playing = false;
        clearTimer();
        figure.setAttribute('data-paused', '');
        paint();
        return;
      }
      figure.removeAttribute('data-paused');
      if (step < 0 || isLastStep()) {
        openFlow({ flowIndex: flow, fromStep: 0 });
        return;
      }
      playing = true;
      paint();
      scheduleNext();
    },
    listenerOpts,
  );

  for (const [nodeName, el] of nodes) {
    el.addEventListener('pointerenter', () => setNear({ nodeName, active: true }), listenerOpts);
    el.addEventListener('pointerleave', () => setNear({ nodeName, active: false }), listenerOpts);
    el.addEventListener('focus', () => setNear({ nodeName, active: true }), listenerOpts);
    el.addEventListener('blur', () => setNear({ nodeName, active: false }), listenerOpts);
  }

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(grid);
  }

  let intersectionObserver: IntersectionObserver | undefined;
  if (typeof IntersectionObserver !== 'undefined') {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) {
          return;
        }
        figure.toggleAttribute('data-away', !entry.isIntersecting);
        if (entry.intersectionRatio >= 0.3 && !started && flow >= 0) {
          started = true;
          if (!isStill()) {
            openFlow({ flowIndex: 0, fromStep: 0 });
          }
        }
      },
      { threshold: [0, 0.3] },
    );
    intersectionObserver.observe(figure);
  }

  measure();
  paint();

  return (): void => {
    listenerController.abort();
    clearTimer();
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    lines.remove();
    for (const word of words) {
      word.el.remove();
    }
  };
}

export function initReveal(root?: Document | HTMLElement): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return (): void => undefined;
  }

  const scope = root ?? document;
  const targets = [...scope.querySelectorAll<HTMLElement>('[data-reveal]')];
  if (targets.length === 0) {
    return (): void => undefined;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isCalm = (): boolean =>
    reducedMotion.matches || document.documentElement.hasAttribute('data-calm');

  if (isCalm() || typeof IntersectionObserver === 'undefined') {
    for (const el of targets) {
      el.setAttribute('data-in', 'now');
    }
    return (): void => undefined;
  }

  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const pending: HTMLElement[] = [];

  // Mark everything already in or above the initial viewport BEFORE turning on data-motion,
  // so above-the-fold content never hides even if subsequent setup fails.
  for (const el of targets) {
    const rect = el.getBoundingClientRect();
    if (rect.top < viewportHeight) {
      el.setAttribute('data-in', 'now');
      continue;
    }
    pending.push(el);
  }

  document.documentElement.setAttribute('data-motion', '');

  if (pending.length === 0) {
    return (): void => undefined;
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) {
        continue;
      }
      entry.target.setAttribute('data-in', 'late');
      observer.unobserve(entry.target);
    }
  });

  for (const el of pending) {
    observer.observe(el);
  }

  const revealAllIfCalm = (): void => {
    if (!isCalm()) {
      return;
    }
    for (const el of pending) {
      if (!el.hasAttribute('data-in')) {
        el.setAttribute('data-in', 'now');
      }
    }
    observer.disconnect();
  };

  const controller = new AbortController();
  document.addEventListener('dk-motion', revealAllIfCalm, { signal: controller.signal });
  reducedMotion.addEventListener('change', revealAllIfCalm, { signal: controller.signal });

  return (): void => {
    controller.abort();
    observer.disconnect();
  };
}
