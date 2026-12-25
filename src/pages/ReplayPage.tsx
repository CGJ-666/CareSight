import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  Crosshair,
  SearchX,
  ShieldCheck,
  Star,
} from 'lucide-react';
import {
  CAREGIVER_MAP,
  CLUE_TYPE_ORDER,
  ELDER_MAP,
  INSTITUTION_MAP,
  SERVICE_MAP,
} from '@/domain/catalog';
import {
  effectiveStatusOf,
  evaluateClip,
} from '@/domain/compliance/engine';
import { RULE_MAP } from '@/domain/compliance/rules';
import {
  formatClockPrecise,
  formatMinutes,
  formatPercent,
  formatShortDate,
} from '@/domain/format';
import { useRegulation } from '@/state/RegulationStore';
import {
  FPS,
  type EffectiveFinding,
  type SceneType,
  type ServiceClip,
} from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ComplianceBadge } from '@/components/ui/StatusBadge';
import { SceneStage } from '@/components/player/SceneStage';
import { PlayerControls } from '@/components/player/PlayerControls';
import { ClipTimeline } from '@/components/player/ClipTimeline';
import { RuleChecklist } from '@/components/player/RuleChecklist';
import { ClueEvidenceCard } from '@/components/player/ClueEvidenceCard';

const DEFAULT_CLIP_ID = 'KP-025';

const SCENE_LABEL: Record<SceneType, string> = {
  bedside: '床边进食照护',
  bath: '床边擦浴照护',
  turn: '翻身叩背照护',
  toilet: '卫浴如厕照护',
  walker: '助行器行走训练',
  oral: '床边口腔清洁',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sortCluePriority(a: EffectiveFinding, b: EffectiveFinding): number {
  const dismissedDiff = Number(a.review === 'dismissed') - Number(b.review === 'dismissed');
  if (dismissedDiff !== 0) return dismissedDiff;
  const severityDiff = Number(b.severity === 'high') - Number(a.severity === 'high');
  if (severityDiff !== 0) return severityDiff;
  return CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type) || a.id.localeCompare(b.id);
}

export default function ReplayPage() {
  const { clipId } = useParams();
  const location = useLocation();
  const { clips } = useRegulation();
  const defaultClip = clips.find((item) => item.id === DEFAULT_CLIP_ID) ?? clips[0];
  const clip = clipId ? clips.find((item) => item.id === clipId) : defaultClip;

  if (!clip) {
    return (
      <>
        <PageHeader
          eyebrow="服务回放 · 骨架过程核验"
          title="未找到服务片段"
          description="该片段编号不在当前演示数据中，可能已被移除或链接有误。"
        />
        <div className="card">
          <EmptyState
            icon={<SearchX size={26} />}
            title="无法加载回放片段"
            description="请返回服务检索，重新选择机构、护理员或服务项目后再定位回放。"
            action={
              <Link to="/search" className="btn btn--primary">
                前往服务检索
              </Link>
            }
          />
        </div>
      </>
    );
  }

  return <ReplayWorkbench key={`${clip.id}:${location.search}`} clip={clip} />;
}

function ReplayWorkbench({ clip }: { clip: ServiceClip }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { clips, effectiveFindings, processFinding } = useRegulation();
  const duration = clip.clipDuration;
  const frameCount = clip.frames.length;
  const institution = INSTITUTION_MAP[clip.institutionId];
  const caregiver = CAREGIVER_MAP[clip.caregiverId];
  const elder = ELDER_MAP[clip.elderId];
  const service = SERVICE_MAP[clip.serviceId];
  const rule = RULE_MAP[clip.serviceId];

  const initial = useMemo(() => {
    const clueParam = searchParams.get('clue');
    const clue = clueParam
      ? effectiveFindings.find((finding) => finding.id === clueParam && finding.clipId === clip.id) ?? null
      : null;
    const rawT = searchParams.get('t');
    const parsedT = rawT !== null && rawT.trim() !== '' ? Number(rawT) : Number.NaN;
    const startAt = Number.isFinite(parsedT)
      ? clamp(parsedT, 0, clip.clipDuration)
      : clue
        ? clamp(clue.focusSec, 0, clip.clipDuration)
        : 0;
    return { clue, startAt };
    // 仅在片段挂载时读取深链参数；状态更新不应重置播放位置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [currentTime, setCurrentTime] = useState(initial.startAt);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showScene, setShowScene] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [tab, setTab] = useState<'info' | 'rules'>(initial.clue ? 'rules' : 'info');
  const [selectedClueId, setSelectedClueId] = useState<string | null>(initial.clue?.id ?? null);
  const timeRef = useRef(initial.startAt);

  const evaluation = useMemo(() => evaluateClip(clip, rule), [clip, rule]);
  const clipFindings = useMemo(
    () => effectiveFindings.filter((finding) => finding.clipId === clip.id),
    [effectiveFindings, clip.id],
  );
  const activeClipFindings = useMemo(
    () =>
      clipFindings
        .filter((finding) => finding.review !== 'dismissed')
        .sort((a, b) => a.focusSec - b.focusSec || a.id.localeCompare(b.id)),
    [clipFindings],
  );
  const orderedFindings = useMemo(
    () => [...clipFindings].sort(sortCluePriority),
    [clipFindings],
  );
  const evidenceFinding = selectedClueId
    ? effectiveFindings.find((finding) => finding.id === selectedClueId && finding.clipId === clip.id) ?? null
    : null;
  const status = effectiveStatusOf(clip.id, effectiveFindings);
  const pendingCount = activeClipFindings.filter((finding) => finding.review === 'pending').length;
  const activeCount = activeClipFindings.length;
  const dismissedCount = clipFindings.filter((finding) => finding.review === 'dismissed').length;

  const seekTo = useCallback(
    (value: number, pause = true) => {
      const next = clamp(value, 0, duration);
      timeRef.current = next;
      setCurrentTime(next);
      if (pause) setPlaying(false);
    },
    [duration],
  );

  const stepFrame = useCallback(
    (delta: number) => {
      setPlaying(false);
      const frame = Math.round(clamp(timeRef.current, 0, duration) * FPS);
      const nextFrame = clamp(frame + delta, 0, frameCount - 1);
      const next = Math.min(duration, nextFrame / FPS);
      timeRef.current = next;
      setCurrentTime(next);
    },
    [duration, frameCount],
  );

  // 暂停时对齐到最近采样帧，保证帧号、时间读数与逐帧步进一致。
  const snapToNearestFrame = useCallback(() => {
    const frame = clamp(Math.round(clamp(timeRef.current, 0, duration) * FPS), 0, frameCount - 1);
    const snapped = Math.min(duration, frame / FPS);
    timeRef.current = snapped;
    setCurrentTime(snapped);
  }, [duration, frameCount]);

  const togglePlay = useCallback(() => {
    if (timeRef.current >= duration - 0.01) {
      timeRef.current = 0;
      setCurrentTime(0);
      setPlaying(true);
      return;
    }
    if (playing) {
      snapToNearestFrame();
      setPlaying(false);
      return;
    }
    setPlaying(true);
  }, [duration, playing, snapToNearestFrame]);

  // 播放时钟：按真实时间增量 × 倍速推进，到末帧自动停止。
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const deltaSeconds = Math.min(0.2, Math.max(0, (now - last) / 1000));
      last = now;
      const next = timeRef.current + deltaSeconds * speed;
      if (next >= duration - 1e-6) {
        timeRef.current = duration;
        setCurrentTime(duration);
        setPlaying(false);
        return;
      }
      timeRef.current = next;
      setCurrentTime(next);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  // 快捷键：空格播放/暂停，左右逐帧，Home/End 首尾；不干扰输入与按钮默认行为。
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const onButton = Boolean(target && target.closest('button, a'));
      if (event.code === 'Space') {
        if (onButton) return;
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepFrame(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepFrame(1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        setSelectedClueId(null);
        seekTo(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        seekTo(duration);
      } else if (event.key === 'Escape') {
        setSelectedClueId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, stepFrame, seekTo, duration]);

  const handleSelectClue = useCallback(
    (finding: EffectiveFinding) => {
      setSelectedClueId(finding.id);
      setTab('rules');
      seekTo(finding.focusSec);
    },
    [seekTo],
  );

  const frameIndex = clamp(Math.floor(currentTime * FPS + 1e-6), 0, frameCount - 1);

  return (
    <>
      <PageHeader
        eyebrow="服务回放 · 骨架过程核验"
        title={service.name}
        description={`${institution?.name ?? ''} · 护理员 ${caregiver?.name ?? ''} 为服务对象 ${elder?.name ?? ''} 提供${service.name}，以脱敏火柴人骨架还原服务过程。`}
        meta={
          <>
            <span className="meta-chip">服务时间 {clip.serviceStart}</span>
            <span className="meta-chip">实际服务 {formatMinutes(clip.actualMinutes)}</span>
            <span className="meta-chip">回放片段 {duration} 秒 · 5 fps</span>
            <span className="meta-chip meta-chip--soft">{SCENE_LABEL[clip.sceneType]}</span>
          </>
        }
        actions={
          <div className="replay-head-actions">
            <ComplianceBadge status={status} />
            <label className="clip-select" htmlFor="clip-switcher">
              <span className="clip-select__label">切换片段</span>
              <span className="clip-select__control">
                <select
                  id="clip-switcher"
                  value={clip.id}
                  onChange={(event) => navigate(`/replay/${event.target.value}`)}
                >
                  {clips.map((item) => {
                    const itemService = SERVICE_MAP[item.serviceId];
                    const itemElder = ELDER_MAP[item.elderId];
                    return (
                      <option key={item.id} value={item.id}>
                        {item.id} · {formatShortDate(item.serviceStart.slice(0, 10))} {item.serviceStart.slice(11)} · {itemElder?.name} · {itemService?.shortName}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </span>
            </label>
          </div>
        }
      />

      <div className="replay-grid">
        <div className="replay-main">
          <section className="player-card" aria-label="骨架回放播放器">
            <div className="player-card__bar">
              <div className="player-card__bar-title">
                <span className="rec-dot" aria-hidden="true" />
                片段回放
                <span className="player-card__id">{clip.id}</span>
              </div>
              <div className="player-card__toggles">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={showScene}
                    onChange={(event) => setShowScene(event.target.checked)}
                  />
                  <span className="toggle__track" aria-hidden="true" />
                  <span>场景标识</span>
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={showAnnotations}
                    onChange={(event) => setShowAnnotations(event.target.checked)}
                  />
                  <span className="toggle__track" aria-hidden="true" />
                  <span>核验标注</span>
                </label>
              </div>
            </div>

            <SceneStage
              clip={clip}
              time={currentTime}
              showScene={showScene}
              showAnnotations={showAnnotations}
              evidenceFinding={evidenceFinding}
              elderName={elder?.name ?? '服务对象'}
              caregiverName={caregiver?.name ?? '护理员'}
            />

            <PlayerControls
              playing={playing}
              currentTime={currentTime}
              duration={duration}
              frameIndex={frameIndex}
              frameCount={frameCount}
              speed={speed}
              onTogglePlay={togglePlay}
              onSeek={(value) => seekTo(value, true)}
              onStep={stepFrame}
              onSpeedChange={setSpeed}
            />
          </section>

          <ClipTimeline
            clip={clip}
            currentTime={currentTime}
            activeClueId={selectedClueId}
            activeFindings={activeClipFindings}
            onSeek={(value) => seekTo(value, true)}
            onSelectClue={handleSelectClue}
          />

          <div className="replay-notes">
            <span><i className="note-dot note-dot--teal" />骨架由 17 个关键点实时连线生成，不含原始影像</span>
            <span><i className="note-dot note-dot--gold" />设施与人物共用同一坐标系，保持真实空间关系</span>
            <span><i className="note-dot note-dot--red" />红色虚线框为当前选中疑点的证据时段</span>
          </div>
        </div>

        <aside className="replay-side" aria-label="片段详情与合规核验">
          <div className="side-tabs" role="tablist" aria-label="片段信息面板">
            <button
              type="button"
              role="tab"
              id="replay-tab-info"
              aria-selected={tab === 'info'}
              aria-controls="replay-panel"
              className={`side-tab ${tab === 'info' ? 'is-active' : ''}`}
              onClick={() => setTab('info')}
            >
              服务信息
            </button>
            <button
              type="button"
              role="tab"
              id="replay-tab-rules"
              aria-selected={tab === 'rules'}
              aria-controls="replay-panel"
              className={`side-tab ${tab === 'rules' ? 'is-active' : ''}`}
              onClick={() => setTab('rules')}
            >
              合规核验
              {activeCount > 0 ? <span className="side-tab__count">{activeCount}</span> : null}
            </button>
          </div>

          <div className="side-panel" id="replay-panel" role="tabpanel" aria-labelledby={tab === 'info' ? 'replay-tab-info' : 'replay-tab-rules'}>
            {tab === 'info' ? (
              <div className="info-view">
                <div className="info-status-row">
                  <div>
                    <div className="info-kicker">当前有效达标状态</div>
                    <ComplianceBadge status={status} />
                  </div>
                  <div className="info-status-note">
                    {activeCount > 0
                      ? `有效疑点 ${activeCount} 条${pendingCount > 0 ? `，其中 ${pendingCount} 条待核查` : ''}`
                      : dismissedCount > 0
                        ? '线索均已排除，片段恢复合规'
                        : '规则项全部满足，未识别到疑点'}
                  </div>
                </div>

                <dl className="info-list">
                  <div>
                    <dt>服务对象</dt>
                    <dd>
                      {elder?.name}
                      <span>{elder?.gender} · {elder?.age} 岁 · {elder?.careLevel}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>护理员</dt>
                    <dd>
                      {caregiver?.name}
                      <span>{caregiver?.title}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>服务机构</dt>
                    <dd>{institution?.name}</dd>
                  </div>
                  <div>
                    <dt>服务时间</dt>
                    <dd>{clip.serviceStart}</dd>
                  </div>
                  <div>
                    <dt>实际服务时长</dt>
                    <dd>{formatMinutes(clip.actualMinutes)}</dd>
                  </div>
                  <div>
                    <dt>回放片段时长</dt>
                    <dd>{duration} 秒 <span>共 {frameCount} 帧，5 fps 采样</span></dd>
                  </div>
                  <div>
                    <dt>片段编号</dt>
                    <dd className="mono">{clip.id}</dd>
                  </div>
                  <div>
                    <dt>场景类型</dt>
                    <dd>{SCENE_LABEL[clip.sceneType]}</dd>
                  </div>
                </dl>

                <div className="rule-brief">
                  <div className="rule-brief__head">
                    <span>适用服务规则</span>
                    <em>{rule.clause}</em>
                  </div>
                  <div className="rule-brief__chips">
                    {rule.requiredActions.map((item) => (
                      <span key={item.action} className={`action-chip ${item.core ? 'action-chip--core' : ''}`}>
                        {item.core ? <Star size={11} aria-hidden="true" /> : null}
                        {item.label}
                      </span>
                    ))}
                  </div>
                  <div className="rule-brief__facts">
                    <span>最低服务时长 <strong>{rule.minMinutes} 分钟</strong></span>
                    <span>有效动作占比 <strong>≥ {Math.round(rule.minEffectiveRatio * 100)}%</strong></span>
                    <span>最长空档 <strong>≤ {rule.maxIdleSec} 秒</strong></span>
                  </div>
                </div>

                <div className="info-hint">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  实际时长达标：{evaluation.durationMet ? '满足' : '未满足'}，当前实测有效动作占比 {formatPercent(evaluation.effectiveRatio)}。
                </div>
              </div>
            ) : (
              <div className="rules-view">
                {evidenceFinding ? (
                  <div className="evidence-banner">
                    <div>
                      <span className="evidence-banner__kicker">正在核验证据</span>
                      <strong>{evidenceFinding.title}</strong>
                      <span>{formatClockPrecise(evidenceFinding.evidenceStart)} – {formatClockPrecise(evidenceFinding.evidenceEnd)}</span>
                    </div>
                    <button type="button" className="text-btn" onClick={() => setSelectedClueId(null)}>
                      取消高亮
                    </button>
                  </div>
                ) : null}

                <RuleChecklist rule={rule} evaluation={evaluation} actualMinutes={clip.actualMinutes} />

                <div className="side-section-head">
                  <div>
                    <h3>疑点线索</h3>
                    <p>点击“定位证据时刻”可在回放画面中高亮证据时段</p>
                  </div>
                  <span className="side-section-head__count">
                    {activeCount === 0 ? '无有效疑点' : `有效 ${activeCount} 条`}
                    {dismissedCount > 0 ? ` · 已排除 ${dismissedCount} 条` : ''}
                  </span>
                </div>

                {orderedFindings.length === 0 ? (
                  <div className="side-success">
                    <ShieldCheck size={22} aria-hidden="true" />
                    <div>
                      <strong>规则核验通过</strong>
                      <p>动作序列、服务时长与有效覆盖均符合“{service.name}”的监管规则要求，未生成疑点线索。</p>
                    </div>
                  </div>
                ) : (
                  <div className="clue-card-list">
                    {orderedFindings.map((finding) => (
                      <ClueEvidenceCard
                        key={finding.id}
                        finding={finding}
                        clip={clip}
                        onSeek={(time) => {
                          setSelectedClueId(finding.id);
                          seekTo(time);
                        }}
                        onProcess={(action) => processFinding(finding.id, action)}
                        defaultOpen={finding.id === selectedClueId || finding.review !== 'dismissed'}
                      />
                    ))}
                  </div>
                )}

                <div className="rules-footnote">
                  <Crosshair size={14} aria-hidden="true" />
                  确认或排除后将立即同步到检索、疑点线索与监管台账；已排除线索保留为历史记录，不参与有效达标计算。
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
