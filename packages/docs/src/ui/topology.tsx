import { useEffect, useMemo, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { parseInlineText } from '../shared/slug.js';
import type {
  IconName,
  TopologyFlow,
  TopologySpec,
  TopologyTone,
} from '../shared/types.js';
import { mountTopology } from '../topology/index.js';
import { InlineSpans } from './blocks.js';
import { DocsLink } from './context.js';
import { DocsIcon } from './icons.js';

function joinClassNames(options: { base: string; extra?: string }): string {
  if (!options.extra) {
    return options.base;
  }
  return `${options.base} ${options.extra}`;
}

function createKeyDisambiguator(): (rawBase: string) => string {
  const counts = new Map<string, number>();
  return (rawBase: string): string => {
    const base = rawBase.length > 0 ? rawBase : 'item';
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    if (seen === 0) {
      return base;
    }
    return `${base}#${String(seen)}`;
  };
}

/* ---------- TopologyNode ---------- */

export interface TopologyBlockItem {
  name: string;
  icon?: IconName;
  label: ReactNode;
  detail?: ReactNode;
}

export interface TopologyNodeProps {
  name: string;
  kind?: 'default' | 'sealed' | 'block';
  href?: string;
  icon?: IconName;
  title: ReactNode;
  subtitle?: ReactNode;
  items?: readonly TopologyBlockItem[];
  className?: string;
}

export function TopologyNode({
  name,
  kind = 'default',
  href,
  icon,
  title,
  subtitle,
  items,
  className,
}: TopologyNodeProps): ReactElement {
  const nodeClass = joinClassNames({ base: 'dk-node', extra: className });
  const kindAttr = kind !== 'default' ? kind : undefined;

  const content = (
    <>
      {icon ? <DocsIcon name={icon} /> : null}
      <b>{title}</b>
      {subtitle !== undefined ? <small>{subtitle}</small> : null}
      {kind === 'block' && items && items.length > 0 ? (
        <ul className="dk-node-items">
          {items.map((item) => (
            <li key={item.name} data-n={item.name}>
              {item.icon ? <DocsIcon name={item.icon} /> : <span aria-hidden="true" />}
              <span>{item.label}</span>
              {item.detail !== undefined ? <small>{item.detail}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );

  if (href) {
    return (
      <DocsLink to={href} className={nodeClass} data-n={name} data-kind={kindAttr}>
        {content}
      </DocsLink>
    );
  }

  return (
    <div className={nodeClass} data-n={name} data-kind={kindAttr}>
      {content}
    </div>
  );
}

/* ---------- TopologyZone ---------- */

export interface TopologyZoneProps {
  name: string;
  kind?: 'default' | 'open';
  label?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function TopologyZone({
  name,
  kind = 'default',
  label,
  className,
  children,
}: TopologyZoneProps): ReactElement {
  return (
    <div
      className={joinClassNames({ base: 'dk-zone', extra: className })}
      data-z={name}
      data-kind={kind === 'open' ? 'open' : undefined}
    >
      {label !== undefined ? <p className="dk-zone-label">{label}</p> : null}
      {children}
    </div>
  );
}

/* ---------- Topology ---------- */

export interface TopologyLegendItem {
  tone: TopologyTone;
  label: string;
}

export interface TopologyProps {
  title: string;
  spec: TopologySpec;
  flows?: readonly TopologyFlow[];
  legend?: readonly TopologyLegendItem[];
  caption?: ReactNode;
  gridClassName?: string;
  className?: string;
  children?: ReactNode;
}

export function Topology({
  title,
  spec,
  flows,
  legend,
  caption,
  gridClassName,
  className,
  children,
}: TopologyProps): ReactElement {
  const figureRef = useRef<HTMLElement | null>(null);

  const effectiveFlows = useMemo<readonly TopologyFlow[]>(
    () => flows ?? spec.flows ?? [],
    [flows, spec.flows],
  );

  const effectiveSpec = useMemo<TopologySpec>(
    () => (flows ? { ...spec, flows: [...flows] } : spec),
    [flows, spec],
  );

  const serializedSpec = useMemo(
    () => JSON.stringify(effectiveSpec).replaceAll('<', '\\u003c'),
    [effectiveSpec],
  );

  useEffect(() => {
    const figure = figureRef.current;
    if (!figure) {
      return;
    }
    return mountTopology(figure, effectiveSpec);
  }, [effectiveSpec]);

  const nextFlowBtnKey = createKeyDisambiguator();
  const nextFlowListKey = createKeyDisambiguator();
  const nextLegendKey = createKeyDisambiguator();

  return (
    <figure
      ref={figureRef}
      className={joinClassNames({ base: 'dk-figure', extra: className })}
      data-dk="frame"
      aria-label={title}
    >
      <div className="dk-figure-head">
        {effectiveFlows.length > 0 ? (
          // Segmented flow toggle buttons use a flex <div> group without <fieldset> browser defaults.
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
          <div className="dk-seg" role="group" aria-label="Flows">
            {effectiveFlows.map((flow, index) => (
              <button
                key={nextFlowBtnKey(`flow-btn:${flow.name}`)}
                type="button"
                className="dk-chip"
                data-flow={String(index)}
                aria-pressed={index === 0}
              >
                {flow.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="dk-figure-title">{title}</p>
        )}

        <div className="dk-figure-tools">
          <button
            type="button"
            className="dk-btn dk-play"
            data-variant="bare"
            data-now="pause"
            aria-label="Pause animation"
          >
            <span data-when="pause">
              <DocsIcon name="pause" />
              <span>Pause</span>
            </span>
            <span data-when="play">
              <DocsIcon name="play" />
              <span>Play</span>
            </span>
          </button>
        </div>
      </div>

      <div className="dk-figure-body">
        <div
          className={joinClassNames({ base: 'dk-topo', extra: gridClassName })}
          data-topo=""
        >
          {children}
        </div>
      </div>

      <script type="application/json">{serializedSpec}</script>

      {effectiveFlows.length > 0 ? (
        <div className="dk-flows">
          {effectiveFlows.map((flow, flowIndex) => {
            const nextStepKey = createKeyDisambiguator();
            return (
              <ol
                key={nextFlowListKey(`flow-list:${flow.name}`)}
                className="dk-flow"
                aria-label={flow.name}
                data-on={flowIndex === 0 ? '' : undefined}
              >
                {flow.steps.map((step) => (
                  <li key={nextStepKey(`step:${step.text.slice(0, 24)}`)}>
                    <button type="button" className="dk-flow-step">
                      <span>
                        <InlineSpans spans={parseInlineText(step.text)} />
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            );
          })}
        </div>
      ) : null}

      {legend && legend.length > 0 ? (
        <ul className="dk-legend">
          {legend.map((entry) => (
            <li key={nextLegendKey(`${entry.tone}:${entry.label}`)} data-tone={entry.tone}>
              {entry.label}
            </li>
          ))}
        </ul>
      ) : null}

      {caption !== undefined ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
