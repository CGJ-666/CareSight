import type { MouseEvent } from 'react';
import { CLUE_TYPE_SHORT } from '@/domain/catalog';
import type { EffectiveFinding, ServiceClip } from '@/domain/types';

const ACTION_TINTS = [
  { bg: '#dce9ff', border: '#6b96e8', text: '#1b3f8f' },
  { bg: '#e6f0ff', border: '#93b7f2', text: '#254e9e' },
  { bg: '#d5e3fa', border: '#4d7fd9', text: '#17336f' },
  { bg: '#e8eef8', border: '#8ea4c4', text: '#3b4f6e' },
  { bg: '#c9dcf8', border: '#2f62c4', text: '#102b63' },
];

function timecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ClipTimeline({
  clip,
  currentTime,
  activeClueId,
  activeFindings,
  onSeek,
  onSelectClue,
}: {
  clip: ServiceClip;
  currentTime: number;
  activeClueId: string | null;
  activeFindings: EffectiveFinding[];
  onSeek: (time: number) => void;
  onSelectClue: (finding: EffectiveFinding) => void;
}) {
  const duration = clip.clipDuration;
  const percent = (value: number) => Math.max(0, Math.min(100, (value / duration) * 100));
  const ticks: number[] = [];
  for (let t = 0; t <= duration + 0.001; t += 5) ticks.push(Math.min(duration, t));
  if (ticks[ticks.length - 1] < duration - 0.01) ticks.push(duration);
  const playhead = percent(currentTime);

  const handleSurfaceClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('button')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    onSeek(Math.max(0, Math.min(duration, ratio * duration)));
  };

  return (
    <section className="timeline" aria-label="动作与疑点时间轴">
      <div className="timeline__legend">
        <span className="timeline__title">动作与疑点时间轴</span>
        <span className="timeline__readout">播放头 {timecode(currentTime)}</span>
      </div>

      <div
        className="timeline__surface"
        onClick={handleSurfaceClick}
        role="group"
        aria-label="时间轴，点击定位播放时刻"
      >
        <div className="timeline__row timeline__row--actions">
          <span className="timeline__row-label">动作</span>
          <div className="timeline__lane">
            {clip.actions.length === 0 ? (
              <span className="timeline__none">全片未识别到有效服务动作</span>
            ) : (
              clip.actions.map((segment, index) => {
                const tint = ACTION_TINTS[index % ACTION_TINTS.length];
                const left = percent(segment.start);
                const width = Math.max(1.5, percent(segment.end - segment.start));
                const isCurrent = currentTime >= segment.start && currentTime < segment.end;
                return (
                  <div
                    key={`${segment.action}-${segment.start}-${index}`}
                    className={`timeline__segment ${isCurrent ? 'is-current' : ''}`}
                    style={{
                      left: `${left}%`,
                      width: `calc(${width}% - 4px)`,
                      background: tint.bg,
                      borderColor: tint.border,
                      color: tint.text,
                    }}
                    title={`${segment.label} ${timecode(segment.start)}–${timecode(segment.end)}`}
                  >
                    {segment.label}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="timeline__row timeline__row--clues">
          <span className="timeline__row-label">疑点</span>
          <div className="timeline__lane timeline__lane--clues">
            {activeFindings.length === 0 ? (
              <span className="timeline__none timeline__none--ok">未发现未排除的合规疑点</span>
            ) : (
              activeFindings.map((finding) => {
                const at = percent(finding.focusSec);
                return (
                  <button
                    key={finding.id}
                    type="button"
                    className={`timeline__marker ${activeClueId === finding.id ? 'is-active' : ''}`}
                    style={{ left: `${at}%` }}
                    title={`${finding.title}（${finding.ruleClause}）`}
                    aria-label={`定位疑点：${finding.title}`}
                    aria-pressed={activeClueId === finding.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectClue(finding);
                    }}
                  >
                    <span className="timeline__marker-stem" aria-hidden="true" />
                    <span className="timeline__marker-pill">{CLUE_TYPE_SHORT[finding.type]}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="timeline__playhead-layer" aria-hidden="true">
          <span className="timeline__playhead-gutter" />
          <div className="timeline__playhead-track">
            <div className="timeline__playhead" style={{ left: `${playhead}%` }}>
              <span className="timeline__playhead-knob" />
            </div>
          </div>
        </div>
      </div>

      <div className="timeline__ticks" aria-hidden="true">
        {ticks.map((tick) => {
          const isMinor = tick % 10 !== 0 && tick !== duration;
          const isNearEnd = tick !== duration && duration - tick < 5;
          return (
            <span
              key={tick}
              className={`${isMinor ? 'timeline__tick--minor' : ''} ${isNearEnd ? 'timeline__tick--near-end' : ''}`}
              style={{ left: `${percent(tick)}%` }}
            >
              {timecode(tick)}
            </span>
          );
        })}
      </div>
    </section>
  );
}
