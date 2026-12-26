import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  SearchX,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { clipsApi, cluesApi } from '@/api/endpoints';
import { getErrorMessage } from '@/api/client';
import { useRequest } from '@/hooks/useRequest';
import { CLUE_TYPE_ORDER } from '@/domain/catalog';
import {
  formatClockPrecise,
  formatMinutes,
  formatShortDate,
} from '@/domain/format';
import {
  FPS,
  type ClipDetail,
  type ClipSummary,
  type ClueDTO,
  type ComplianceStatus,
  type DispositionAction,
  type SceneType,
} from '@/domain/types';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ComplianceBadge } from '@/components/ui/StatusBadge';
import { ErrorState, LoadingState } from '@/components/ui/RequestState';
import { SceneStage } from '@/components/player/SceneStage';
import { PlayerControls } from '@/components/player/PlayerControls';
import { ClipTimeline } from '@/components/player/ClipTimeline';
import { RuleChecklist } from '@/components/player/RuleChecklist';
import { ClueEvidenceCard } from '@/components/player/ClueEvidenceCard';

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

function sortCluePriority(a: ClueDTO, b: ClueDTO): number {
  const dismissedDiff = Number(a.review === 'dismissed') - Number(b.review === 'dismissed');
  if (dismissedDiff !== 0) return dismissedDiff;
  const severityDiff = Number(b.severity === 'high') - Number(a.severity === 'high');
  if (severityDiff !== 0) return severityDiff;
  return CLUE_TYPE_ORDER.indexOf(a.type) - CLUE_TYPE_ORDER.indexOf(b.type) || a.id.localeCompare(b.id);
}

function effectiveStatusFromFindings(findings: ClueDTO[]): ComplianceStatus {
  const active = findings.filter((finding) => finding.review !== 'dismissed');
  if (active.some((finding) => finding.severity === 'high')) return 'violation';
  if (active.length > 0) return 'suspect';
  return 'compliant';
}

export default function ReplayPage() {
  const { clipId } = useParams();
  const location = useLocation();
  const optionsRequest = useRequest((signal) => clipsApi.options(signal), []);
  const effectiveClipId = clipId ?? optionsRequest.data?.defaultClipId ?? '';
  const detailRequest = useRequest(
    (signal) => clipsApi.detail(effectiveClipId, signal),
    [effectiveClipId],
    { enabled: Boolean(effectiveClipId) },
  );

  const options = optionsRequest.data?.results ?? [];
  const errorMessage = detailRequest.error ?? optionsRequest.error;

  const retry = () => {
    if (optionsRequest.error) optionsRequest.refetch();
    if (detailRequest.error) detailRequest.refetch();
  };

  if (errorMessage === '服务片段不存在') {
    return (
      <>
        <PageHeader eyebrow="服务回放" title="未找到服务片段" />
        <div className="card">
          <EmptyState
            icon={<SearchX size={26} />}
            title="无法加载回放片段"
            description="请返回服务检索重新选择片段。"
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

  if (errorMessage) {
    return (
      <>
        <PageHeader eyebrow="服务回放" title="服务回放" />
        <ErrorState message={errorMessage} onRetry={retry} />
      </>
    );
  }

  if (
    optionsRequest.loading ||
    detailRequest.loading ||
    !optionsRequest.data ||
    !detailRequest.data ||
    effectiveClipId === ''
  ) {
    return (
      <>
        <PageHeader eyebrow="服务回放" title="服务回放" />
        <LoadingState label="正在加载回放片段…" />
      </>
    );
  }

  return (
    <ReplayWorkbench
      key={`${detailRequest.data.clip.id}:${location.search}`}
      detail={detailRequest.data}
      options={options}
    />
  );
}

function ReplayWorkbench({
  detail,
  options,
}: {
  detail: ClipDetail;
  options: ClipSummary[];
}) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { clip, context, rule, evaluation } = detail;
  const [findings, setFindings] = useState<ClueDTO[]>(detail.findings);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [processError, setProcessError] = useState<string | null>(null);
  const duration = clip.clipDuration;
  const frameCount = clip.frames.length;

  const initial = useMemo(() => {
    const clueParam = searchParams.get('clue');
    const clue = clueParam
      ? detail.findings.find((finding) => finding.id === clueParam && finding.clipId === clip.id) ?? null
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

  const activeClipFindings = useMemo(
    () =>
      findings
        .filter((finding) => finding.review !== 'dismissed')
        .sort((a, b) => a.focusSec - b.focusSec || a.id.localeCompare(b.id)),
    [findings],
  );
  const orderedFindings = useMemo(
    () => [...findings].sort(sortCluePriority),
    [findings],
  );
  const evidenceFinding = selectedClueId
    ? findings.find((finding) => finding.id === selectedClueId && finding.clipId === clip.id) ?? null
    : null;
  const status = effectiveStatusFromFindings(findings);
  const pendingCount = activeClipFindings.filter((finding) => finding.review === 'pending').length;
  const activeCount = activeClipFindings.length;
  const dismissedCount = findings.filter((finding) => finding.review === 'dismissed').length;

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
    (finding: ClueDTO) => {
      setSelectedClueId(finding.id);
      setTab('rules');
      seekTo(finding.focusSec);
    },
    [seekTo],
  );

  const handleProcess = useCallback(async (findingId: string, action: DispositionAction) => {
    if (processingId) return;
    setProcessingId(findingId);
    setProcessError(null);
    try {
      const updated = await cluesApi.dispose(findingId, action);
      setFindings((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (reason) {
      setProcessError(getErrorMessage(reason));
    } finally {
      setProcessingId(null);
    }
  }, [processingId]);

  const frameIndex = clamp(Math.floor(currentTime * FPS + 1e-6), 0, frameCount - 1);

  return (
    <>
      <PageHeader
        eyebrow="服务回放"
        title={context.serviceName}
        meta={
          <>
            <span className="meta-chip">服务时间 {clip.serviceStart}</span>
            <span className="meta-chip">实际服务 {formatMinutes(clip.actualMinutes)}</span>
            <span className="meta-chip">片段时长 {duration} 秒</span>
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
                  {options.map((item) => (
                    <option key={item.id} value={item.id}>
                      {formatShortDate(item.serviceStart.slice(0, 10))} {item.serviceStart.slice(11)} · {item.elderName} · {item.serviceShortName}
                    </option>
                  ))}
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
              elderName={context.elderName}
              caregiverName={context.caregiverName}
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
                      {context.elderName}
                      <span>{context.elderGender} · {context.elderAge} 岁 · {context.elderCareLevel}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>护理员</dt>
                    <dd>
                      {context.caregiverName}
                      <span>{context.caregiverTitle}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>服务机构</dt>
                    <dd>{context.institutionName}</dd>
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
                    <dd>{duration} 秒</dd>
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

                {processError ? (
                  <div className="inline-alert" role="alert">
                    {processError}
                  </div>
                ) : null}

                <RuleChecklist rule={rule} evaluation={evaluation} actualMinutes={clip.actualMinutes} />

                <div className="side-section-head">
                  <h3>疑点线索</h3>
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
                    </div>
                  </div>
                ) : (
                  <div className="clue-card-list">
                    {orderedFindings.map((finding) => (
                      <ClueEvidenceCard
                        key={finding.id}
                        finding={finding}
                        clip={clip}
                        processing={processingId === finding.id}
                        onSeek={(time) => {
                          setSelectedClueId(finding.id);
                          seekTo(time);
                        }}
                        onProcess={(action) => handleProcess(finding.id, action)}
                        defaultOpen={finding.id === selectedClueId || finding.review !== 'dismissed'}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
