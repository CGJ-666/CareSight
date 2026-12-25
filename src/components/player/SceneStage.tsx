import type { ReactNode } from 'react';
import {
  currentActionAt,
  interpolateElement,
  sampleJointsAt,
} from '@/domain/skeleton/compile';
import { formatClockPrecise } from '@/domain/format';
import type { EffectiveFinding, SceneElement, ServiceClip } from '@/domain/types';
import { SkeletonLayer } from './SkeletonStage';

const STROKE = '#5578b0';
const WOOD = '#8fa2c0';

function sortedForBack(elements: SceneElement[]): SceneElement[] {
  const zoneKinds = ['bathroomZone', 'window', 'door', 'route'];
  return [...elements].sort((a, b) => {
    const az = zoneKinds.includes(a.kind) ? 0 : 1;
    const bz = zoneKinds.includes(b.kind) ? 0 : 1;
    return az - bz;
  });
}

function renderFacility(element: SceneElement, x: number, y: number) {
  const { width: w, height: h } = element;
  switch (element.kind) {
    case 'bathroomZone':
      return (
        <g key={element.id}>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            rx={14}
            fill="rgba(29,78,216,0.055)"
            stroke="#6c93d0"
            strokeWidth={1.6}
            strokeDasharray="7 6"
          />
          <path
            d={`M${x + 14} ${y + h - 14} h${w - 28}`}
            stroke="#aac3e6"
            strokeWidth={1}
            strokeDasharray="3 6"
          />
        </g>
      );
    case 'route':
      return (
        <g key={element.id}>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            rx={9}
            fill="rgba(96,165,250,0.10)"
            stroke="#85a8e3"
            strokeWidth={1.3}
            strokeDasharray="6 5"
          />
          {[0, 1, 2, 3, 4, 5].map((index) => {
            const cx = x + 58 + index * 88;
            return (
              <path
                key={index}
                d={`M${cx} ${y + 6} l8 5 l-8 5`}
                fill="none"
                stroke="#7e9fd9"
                strokeWidth={1.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
        </g>
      );
    case 'window':
      return (
        <g key={element.id} opacity={0.9}>
          <rect x={x} y={y} width={w} height={h} rx={5} fill="#eaf2ff" stroke="#9cb8e0" strokeWidth={1.6} />
          <line x1={x + w / 2} x2={x + w / 2} y1={y} y2={y + h} stroke="#b5cbe9" strokeWidth={1.2} />
          <line x1={x} x2={x + w} y1={y + h / 2} y2={y + h / 2} stroke="#b5cbe9" strokeWidth={1.2} />
          <line x1={x - 7} x2={x + w + 7} y1={y + h + 5} y2={y + h + 5} stroke="#9cb8e0" strokeWidth={1.6} strokeLinecap="round" />
        </g>
      );
    case 'door':
      return (
        <g key={element.id}>
          <rect x={x} y={y} width={w} height={h} rx={3} fill="#eef3fb" stroke={WOOD} strokeWidth={1.6} />
          <rect x={x + 4} y={y + 8} width={w - 8} height={h * 0.38} rx={2} fill="none" stroke="#a9bbd8" strokeWidth={1} />
          <rect x={x + 4} y={y + h * 0.5} width={w - 8} height={h * 0.36} rx={2} fill="none" stroke="#a9bbd8" strokeWidth={1} />
          <circle cx={x + 4} cy={y + h * 0.5 - 6} r={2.2} fill={WOOD} />
        </g>
      );
    case 'handrail':
      return (
        <g key={element.id}>
          <rect x={x} y={y} width={w} height={h} rx={h / 2} fill="#e4edfb" stroke="#8ea5cb" strokeWidth={1.5} />
          {[0.08, 0.34, 0.62, 0.9].map((ratio) => (
            <line
              key={ratio}
              x1={x + w * ratio}
              x2={x + w * ratio}
              y1={y - 13}
              y2={y + h}
              stroke="#9fb3d3"
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          ))}
        </g>
      );
    case 'bed':
      return (
        <g key={element.id}>
          <rect x={x - 6} y={y - 32} width={12} height={h + 34} rx={4} fill="#c9dbf5" stroke="#6e91cc" strokeWidth={1.5} />
          <rect x={x + 8} y={y + h} width={10} height={22} rx={3} fill="#bed2ef" stroke="#6e91cc" strokeWidth={1.2} />
          <rect x={x + w - 18} y={y + h} width={10} height={18} rx={3} fill="#bed2ef" stroke="#6e91cc" strokeWidth={1.2} />
          <rect x={x} y={y} width={w} height={h} rx={10} fill="#edf4fe" stroke={STROKE} strokeWidth={1.8} />
          <rect x={x + 7} y={y - 7} width={w - 14} height={22} rx={9} fill="#fbfdff" stroke="#a9c2e6" strokeWidth={1.2} />
          <rect x={x + 24} y={y - 5} width={62} height={26} rx={11} fill="#FFFFFF" stroke="#b9cbe8" strokeWidth={1.1} />
          <rect x={x + w - 104} y={y + 9} width={90} height={h - 20} rx={6} fill="#d6e4fa" stroke="#a4bfe5" strokeWidth={1.1} />
          <path d={`M${x + w - 88} ${y + 15} l54 20`} stroke="#b7cceb" strokeWidth={1.2} strokeLinecap="round" />
        </g>
      );
    case 'cabinet':
      return (
        <g key={element.id}>
          <rect x={x} y={y} width={w} height={h} rx={7} fill="#f1f5fc" stroke={WOOD} strokeWidth={1.6} />
          <line x1={x + 5} x2={x + w - 5} y1={y + 8} y2={y + 8} stroke="#cdd9ec" strokeWidth={1} />
          <line x1={x + 5} x2={x + w - 5} y1={y + h * 0.54} y2={y + h * 0.54} stroke="#c8d6ea" strokeWidth={1.1} />
          <line x1={x + 5} x2={x + w - 5} y1={y + h * 0.76} y2={y + h * 0.76} stroke="#c8d6ea" strokeWidth={1.1} />
          <rect x={x + w / 2 - 10} y={y + h * 0.34} width={20} height={3.4} rx={1.7} fill={WOOD} opacity={0.7} />
          <rect x={x + w / 2 - 10} y={y + h * 0.64} width={20} height={3.4} rx={1.7} fill={WOOD} opacity={0.7} />
          <rect x={x + w / 2 - 10} y={y + h * 0.86} width={20} height={3.4} rx={1.7} fill={WOOD} opacity={0.7} />
        </g>
      );
    case 'chair':
      return (
        <g key={element.id}>
          <rect x={x + 8} y={y - h * 0.72} width={12} height={h * 0.85} rx={5} fill="#e3ecfa" stroke="#8ca3c8" strokeWidth={1.5} />
          <rect x={x} y={y - 8} width={w} height={16} rx={6} fill="#eaf1fc" stroke="#8ca3c8" strokeWidth={1.5} />
          <line x1={x + 12} x2={x + 10} y1={y + 8} y2={y + h} stroke="#7f97be" strokeWidth={2.4} strokeLinecap="round" />
          <line x1={x + w - 12} x2={x + w - 10} y1={y + 8} y2={y + h} stroke="#7f97be" strokeWidth={2.4} strokeLinecap="round" />
          <line x1={x + 14} x2={x + w - 14} y1={y + h * 0.62} y2={y + h * 0.62} stroke="#a6b9d6" strokeWidth={1.2} />
        </g>
      );
    case 'sink':
      return (
        <g key={element.id}>
          <rect x={x} y={y + 16} width={w} height={h - 16} rx={7} fill="#eef4fd" stroke={STROKE} strokeWidth={1.6} />
          <rect x={x} y={y} width={w} height={18} rx={6} fill="#f9fbff" stroke={STROKE} strokeWidth={1.6} />
          <ellipse cx={x + w / 2} cy={y + 11} rx={w * 0.3} ry={5.5} fill="#e4edfc" stroke="#9ab6e0" strokeWidth={1.1} />
          <path
            d={`M${x + w / 2} ${y - 3} v-13 c0 -5 14 -5 14 2 v7`}
            fill="none"
            stroke="#6e90c8"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <line x1={x + 22} x2={x + w - 22} y1={y + 16 + (h - 16) * 0.5} y2={y + 16 + (h - 16) * 0.5} stroke="#c5d5ec" strokeWidth={1.1} />
          <rect x={x + w / 2 - 9} y={y + 16 + (h - 16) * 0.72} width={18} height={3.2} rx={1.6} fill="#7c9bd0" opacity={0.65} />
        </g>
      );
    case 'toilet':
      return (
        <g key={element.id}>
          <rect x={x + w * 0.16} y={y - 4} width={w * 0.68} height={h * 0.34} rx={8} fill="#eef4fe" stroke={STROKE} strokeWidth={1.7} />
          <line x1={x + w * 0.28} x2={x + w * 0.72} y1={y + h * 0.12} y2={y + h * 0.12} stroke="#bad0ee" strokeWidth={1.2} />
          <circle cx={x + w * 0.5} cy={y + h * 0.22} r={3} fill="#a9c2e6" />
          <path
            d={`M${x + w * 0.14} ${y + h * 0.36} h${w * 0.72} v${h * 0.22} c0 ${h * 0.2} -${w * 0.15} ${h * 0.26} -${w * 0.36} ${h * 0.26} c-${w * 0.21} 0 -${w * 0.36} -${h * 0.06} -${w * 0.36} -${h * 0.26} Z`}
            fill="#f4f8fe"
            stroke={STROKE}
            strokeWidth={1.8}
          />
          <ellipse cx={x + w * 0.5} cy={y + h * 0.41} rx={w * 0.32} ry={h * 0.085} fill="#e4eefc" stroke="#98b5df" strokeWidth={1.2} />
          <rect x={x + w * 0.36} y={y + h * 0.8} width={w * 0.28} height={h * 0.14} rx={4} fill="#dfebfa" stroke={STROKE} strokeWidth={1.4} />
        </g>
      );
    case 'walker':
      return (
        <g key={element.id}>
          <path
            d={`M${x + 9} ${y + 4} H${x + 29} L${x + 17} ${y + h - 16} H${x + 4} Z`}
            fill="rgba(59,130,246,0.08)"
            stroke="#2f62c4"
            strokeWidth={3.2}
            strokeLinejoin="round"
          />
          <path
            d={`M${x + w - 9} ${y + 4} H${x + w - 29} L${x + w - 17} ${y + h - 16} H${x + w - 4} Z`}
            fill="rgba(59,130,246,0.08)"
            stroke="#2f62c4"
            strokeWidth={3.2}
            strokeLinejoin="round"
          />
          <line x1={x + 17} x2={x + w - 17} y1={y + h * 0.56} y2={y + h * 0.56} stroke="#2f62c4" strokeWidth={3.2} strokeLinecap="round" />
          <line x1={x + 8} x2={x + w - 8} y1={y + 6} y2={y + 6} stroke="#3b74d6" strokeWidth={5} strokeLinecap="round" />
          <circle cx={x + 6} cy={y + h - 14} r={6.5} fill="#fbfdff" stroke="#2f62c4" strokeWidth={2.4} />
          <circle cx={x + w - 6} cy={y + h - 14} r={6.5} fill="#fbfdff" stroke="#2f62c4" strokeWidth={2.4} />
          <circle cx={x + 18} cy={y + h - 13} r={4.4} fill="#fbfdff" stroke="#2f62c4" strokeWidth={1.8} />
          <circle cx={x + w - 18} cy={y + h - 13} r={4.4} fill="#fbfdff" stroke="#2f62c4" strokeWidth={1.8} />
        </g>
      );
    default:
      return null;
  }
}

function labelPoint(element: SceneElement, x: number, y: number): { x: number; y: number; anchor: 'start' | 'middle' } {
  const { width: w, height: h } = element;
  switch (element.kind) {
    case 'bathroomZone':
      return { x: x + 12, y: y + 16, anchor: 'start' };
    case 'bed':
      return { x: x + 12, y: y + h + 21, anchor: 'start' };
    case 'chair':
      return { x: x + w / 2, y: y + h + 18, anchor: 'middle' };
    case 'cabinet':
      return { x: x + w / 2, y: y - 16, anchor: 'middle' };
    case 'sink':
      return { x: x + w / 2, y: y - 15, anchor: 'middle' };
    case 'toilet':
      return { x: x + w / 2, y: y + h + 18, anchor: 'middle' };
    case 'walker':
      return { x: x + w / 2, y: y - 16, anchor: 'middle' };
    case 'handrail':
      return { x: x + w / 2, y: y - 24, anchor: 'middle' };
    case 'route':
      return { x: x + w / 2, y: y + 15, anchor: 'middle' };
    default:
      return { x: x + w / 2, y: y - 16, anchor: 'middle' };
  }
}

function FacilityLabel({
  text,
  x,
  y,
  anchor,
  zone = false,
}: {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle';
  zone?: boolean;
}) {
  const width = text.length * 12.4 + 18;
  let left = anchor === 'middle' ? x - width / 2 : x;
  left = Math.max(6, Math.min(994 - width, left));
  const top = Math.max(8, Math.min(596, y - 12));
  return (
    <g className="facility-label">
      <rect
        x={left}
        y={top}
        width={width}
        height={23}
        rx={5}
        fill={zone ? 'rgba(29,78,216,0.92)' : 'rgba(255,255,255,0.94)'}
        stroke={zone ? 'rgba(29,78,216,0.92)' : '#c3d2ea'}
        strokeWidth={1}
      />
      <text
        x={left + width / 2}
        y={top + 15.6}
        textAnchor="middle"
        fontSize={12}
        fontWeight={600}
        fill={zone ? '#f4f8ff' : '#36507d'}
      >
        {text}
      </text>
    </g>
  );
}

export function SceneStage({
  clip,
  time,
  showScene,
  showAnnotations,
  evidenceFinding,
  elderName,
  caregiverName,
  children,
}: {
  clip: ServiceClip;
  time: number;
  showScene: boolean;
  showAnnotations: boolean;
  evidenceFinding?: EffectiveFinding | null;
  elderName: string;
  caregiverName: string;
  children?: ReactNode;
}) {
  const joints = sampleJointsAt(clip.frames, time);
  const currentAction = currentActionAt(clip.actions, time);
  const positions = new Map<string, { x: number; y: number }>();
  for (const element of clip.scene.elements) {
    positions.set(element.id, interpolateElement(element, time));
  }
  const backElements = sortedForBack(clip.scene.elements);

  return (
    <div className="stage">
      <div className="stage__meta" aria-hidden="true">
        <span className="stage__meta-item">
          <i className="stage-dot stage-dot--elder" /> 服务对象
        </span>
        <span className="stage__meta-item">
          <i className="stage-dot stage-dot--caregiver" /> 护理员
        </span>
        <span className="stage__meta-tag">脱敏骨架</span>
      </div>

      <svg
        className="stage__svg"
        viewBox={`0 0 ${clip.scene.width} ${clip.scene.height}`}
        role="img"
        aria-label={`${elderName}与护理员${caregiverName}的骨架回放画面，当前时刻 ${formatClockPrecise(time)}`}
      >
        <defs>
          <pattern id="stage-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" stroke="#dce7f5" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={1000} height={620} fill="#f5f8fd" />
        <rect width={1000} height={620} fill="url(#stage-grid)" opacity={0.72} />
        <rect y={530} width={1000} height={90} fill="#ebf2fc" />
        <line x1={0} y1={530} x2={1000} y2={530} stroke="#c4d4ec" strokeWidth={1.4} />
        <rect x={14} y={14} width={972} height={592} rx={18} fill="none" stroke="#d8e4f4" strokeWidth={1.2} />

        {showScene ? (
          <g className="facility-layer">
            {backElements.map((element) => {
              const position = positions.get(element.id) ?? { x: element.x, y: element.y };
              return renderFacility(element, position.x, position.y);
            })}
          </g>
        ) : null}

        {children ?? (
          <SkeletonLayer
            joints={joints}
            elderName={elderName}
            caregiverName={caregiverName}
            showNames={showScene}
          />
        )}

        {showScene ? (
          <g className="facility-labels">
            {backElements.map((element) => {
              if (!element.label) return null;
              const position = positions.get(element.id) ?? { x: element.x, y: element.y };
              const point = labelPoint(element, position.x, position.y);
              return (
                <FacilityLabel
                  key={element.id}
                  text={element.label}
                  x={point.x}
                  y={point.y}
                  anchor={point.anchor}
                  zone={element.kind === 'bathroomZone'}
                />
              );
            })}
          </g>
        ) : null}

        {showAnnotations && evidenceFinding ? (
          <g className="stage__evidence-layer" pointerEvents="none">
            <rect x={5} y={5} width={990} height={610} rx={16} fill="rgba(180,35,24,0.04)" stroke="#b42318" strokeWidth={2} strokeDasharray="10 7" />
          </g>
        ) : null}
      </svg>

      {showAnnotations && evidenceFinding ? (
        <div className="stage__evidence-tag">
          <span className="stage__evidence-dot" aria-hidden="true" />
          证据时段 {formatClockPrecise(evidenceFinding.evidenceStart)} – {formatClockPrecise(evidenceFinding.evidenceEnd)}
        </div>
      ) : null}

      <div className="stage__action" aria-live="off">
        <span className="stage__action-kicker">当前识别动作</span>
        <strong className={currentAction ? '' : 'stage__action--idle'}>
          {currentAction ? currentAction.label : clip.actions.length === 0 ? '未识别到服务动作' : '动作间歇'}
        </strong>
      </div>
    </div>
  );
}
