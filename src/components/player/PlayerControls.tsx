import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { formatClockPrecise } from '@/domain/format';

export const PLAYBACK_SPEEDS = [0.5, 1, 2, 4] as const;

export function PlayerControls({
  playing,
  currentTime,
  duration,
  frameIndex,
  frameCount,
  speed,
  onTogglePlay,
  onSeek,
  onStep,
  onSpeedChange,
}: {
  playing: boolean;
  currentTime: number;
  duration: number;
  frameIndex: number;
  frameCount: number;
  speed: number;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onStep: (deltaFrames: number) => void;
  onSpeedChange: (speed: number) => void;
}) {
  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  return (
    <div className="player-controls">
      <div className="player-controls__scrub">
        <label className="sr-only" htmlFor="replay-scrubber">
          回放进度
        </label>
        <input
          id="replay-scrubber"
          className="scrubber"
          type="range"
          min={0}
          max={duration}
          step={0.2}
          value={Math.min(duration, currentTime)}
          style={{ ['--progress' as string]: `${progress * 100}%` }}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-valuetext={`${formatClockPrecise(currentTime)}，总时长 ${formatClockPrecise(duration)}`}
        />
        <div className="player-controls__readout">
          <span className="player-controls__time">
            {formatClockPrecise(currentTime)} <i>/</i> {formatClockPrecise(duration)}
          </span>
          <span className="player-controls__frame">
            第 {String(frameIndex + 1).padStart(3, '0')} / {String(frameCount).padStart(3, '0')} 帧 · 5 fps
          </span>
        </div>
      </div>

      <div className="player-controls__bar">
        <div className="player-controls__transport">
          <button
            type="button"
            className="transport-btn"
            aria-label="上一帧"
            title="上一帧（←）"
            onClick={() => onStep(-1)}
          >
            <SkipBack size={17} />
          </button>
          <button
            type="button"
            className={`transport-btn transport-btn--play ${playing ? 'is-playing' : ''}`}
            aria-label={playing ? '暂停回放' : '开始回放'}
            title={playing ? '暂停（空格）' : '播放（空格）'}
            onClick={onTogglePlay}
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <button
            type="button"
            className="transport-btn"
            aria-label="下一帧"
            title="下一帧（→）"
            onClick={() => onStep(1)}
          >
            <SkipForward size={17} />
          </button>
        </div>

        <div className="player-controls__speed" role="group" aria-label="播放倍速">
          <span className="player-controls__speed-label">倍速</span>
          {PLAYBACK_SPEEDS.map((item) => (
            <button
              key={item}
              type="button"
              className={`speed-btn ${speed === item ? 'is-active' : ''}`}
              aria-pressed={speed === item}
              onClick={() => onSpeedChange(item)}
            >
              {item}×
            </button>
          ))}
        </div>

        <div className="player-controls__hint" aria-hidden="true">
          空格 播放 <span>·</span> ← → 逐帧
        </div>
      </div>
    </div>
  );
}
