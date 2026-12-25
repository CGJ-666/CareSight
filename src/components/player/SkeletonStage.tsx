import { BONES, type Joints, type Point } from '@/domain/types';

type ActorName = 'elder' | 'caregiver';

const ACTOR_COLOR: Record<ActorName, string> = {
  elder: '#0B514A',
  caregiver: '#A96B2E',
};

const HEAD_RADIUS = 11.5;

function bonePath(joints: Joints): string {
  return BONES.map(([a, b]) => {
    const pa = joints[a];
    const pb = joints[b];
    return `M${pa[0].toFixed(2)} ${pa[1].toFixed(2)} L${pb[0].toFixed(2)} ${pb[1].toFixed(2)}`;
  }).join(' ');
}

function ActorNameTag({
  label,
  head,
  tone,
}: {
  label: string;
  head: Point;
  tone: ActorName;
}) {
  const width = label.length * 11.6 + 18;
  const x = Math.max(8, Math.min(992 - width, head[0] - width / 2));
  const top = head[1] - HEAD_RADIUS - 34 < 8 ? head[1] + HEAD_RADIUS + 12 : head[1] - HEAD_RADIUS - 34;
  const color = ACTOR_COLOR[tone];
  return (
    <g className="actor-tag">
      <rect
        x={x}
        y={top}
        width={width}
        height={23}
        rx={5}
        fill="rgba(255,255,255,0.92)"
        stroke={color}
        strokeOpacity={0.35}
        strokeWidth={1}
      />
      <circle cx={x + 10} cy={top + 11.5} r={3} fill={color} />
      <text x={x + 18} y={top + 15.5} fontSize={11.4} fontWeight={600} fill={color}>
        {label}
      </text>
    </g>
  );
}

export function SkeletonLayer({
  joints,
  elderName,
  caregiverName,
  showNames,
}: {
  joints: Record<ActorName, Joints>;
  elderName: string;
  caregiverName: string;
  showNames: boolean;
}) {
  const actors: ActorName[] = ['elder', 'caregiver'];
  return (
    <g className="skeleton-layer" aria-hidden="true">
      {actors.map((actor) => {
        const actorJoints = joints[actor];
        const path = bonePath(actorJoints);
        const color = ACTOR_COLOR[actor];
        const head = actorJoints.head;
        return (
          <g key={actor}>
            <path d={path} fill="none" stroke="#F7FAF8" strokeWidth={7.6} strokeLinecap="round" strokeLinejoin="round" opacity={0.88} />
            <path d={path} fill="none" stroke={color} strokeWidth={4.1} strokeLinecap="round" strokeLinejoin="round" />
            <circle cx={head[0]} cy={head[1]} r={HEAD_RADIUS} fill="#F8FBFA" stroke={color} strokeWidth={3.6} />
            {Object.entries(actorJoints).map(([name, point]) =>
              name === 'head' ? null : (
                <circle key={name} cx={point[0]} cy={point[1]} r={2.5} fill={color} stroke="#FFFFFF" strokeWidth={0.8} />
              ),
            )}
            {/* 脊柱与骨盆使用更粗的线，强化人体轴线识别 */}
            <line
              x1={actorJoints.neck[0]}
              y1={actorJoints.neck[1]}
              x2={actorJoints.pelvis[0]}
              y2={actorJoints.pelvis[1]}
              stroke={color}
              strokeWidth={5.2}
              strokeLinecap="round"
            />
          </g>
        );
      })}
      {showNames ? (
        <>
          <ActorNameTag label={`服务对象 ${elderName}`} head={joints.elder.head} tone="elder" />
          <ActorNameTag label={`护理员 ${caregiverName}`} head={joints.caregiver.head} tone="caregiver" />
        </>
      ) : null}
    </g>
  );
}
