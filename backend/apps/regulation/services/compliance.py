import math
from decimal import Decimal, ROUND_HALF_UP

DURATION_MISSING_THRESHOLD = 1.5
EPSILON = 1e-6
CLUE_TYPE_ORDER = ['no_service', 'short_duration', 'missing_action', 'suspected_posing']
DISPOSITION_ACTION_LABEL = {
    'confirm': '确认疑点',
    'dismiss': '排除疑点',
    'start_rectify': '开始整改',
    'close_rectify': '完成整改',
}


def js_round_int(value: float) -> int:
    """与 JavaScript Math.round 对正数一致的取整方式。"""
    return math.floor(value + 0.5)


def js_round_1(value: float) -> float:
    return js_round_int(value * 10) / 10


def js_to_fixed(value: float, digits: int = 1) -> str:
    """按 double 的精确值做四舍五入（half-up），与 JS toFixed 保持一致。"""
    quant = Decimal(1).scaleb(-digits)
    rounded = Decimal(float(value)).quantize(quant, rounding=ROUND_HALF_UP)
    return format(rounded, f'.{digits}f')


def fmt(value: float, digits: int = 1) -> str:
    fixed = js_to_fixed(value, digits)
    if '.' in fixed:
        fixed = fixed.rstrip('0').rstrip('.')
    if fixed in {'-0', ''}:
        return '0'
    return fixed


def fmt_clock(seconds: float) -> str:
    clamped = max(0.0, float(seconds))
    minutes = math.floor(clamped / 60)
    rest = clamped - minutes * 60
    return f'{minutes:02d}:{js_to_fixed(rest, 1).rjust(4, "0")}'


def merge_intervals(intervals: list[dict]) -> list[dict]:
    ordered = sorted(intervals, key=lambda item: (item['start'], item['end']))
    merged: list[dict] = []
    for interval in ordered:
        if not merged or interval['start'] > merged[-1]['end'] + EPSILON:
            merged.append({'start': interval['start'], 'end': interval['end']})
        else:
            merged[-1]['end'] = max(merged[-1]['end'], interval['end'])
    return merged


def find_largest_gap(intervals: list[dict], duration: float) -> dict:
    merged = merge_intervals([item for item in intervals if item['end'] > item['start']])
    cursor = 0.0
    best = {'start': 0.0, 'end': 0.0, 'length': 0.0}
    for interval in merged:
        if interval['start'] > cursor + EPSILON:
            length = interval['start'] - cursor
            if length > best['length']:
                best = {'start': cursor, 'end': interval['start'], 'length': length}
        cursor = max(cursor, interval['end'])
    if cursor < duration - EPSILON:
        length = duration - cursor
        if length > best['length']:
            best = {'start': cursor, 'end': duration, 'length': length}
    return best


def evaluate_clip(clip: dict, rule: dict) -> dict:
    duration = float(clip['clipDuration'])
    intervals: list[dict] = []
    action_seconds: dict[str, float] = {}

    for segment in clip.get('actions') or []:
        start = max(0.0, min(duration, float(segment['start'])))
        end = max(0.0, min(duration, float(segment['end'])))
        if end - start <= EPSILON:
            continue
        intervals.append({'start': start, 'end': end})
        action = segment['action']
        action_seconds[action] = action_seconds.get(action, 0.0) + (end - start)

    merged = merge_intervals(intervals)
    effective_seconds = sum(item['end'] - item['start'] for item in merged)
    effective_ratio = effective_seconds / duration if duration > 0 else 0.0
    max_idle_gap = find_largest_gap(intervals, duration)
    missing_actions = [
        item['action']
        for item in rule['requiredActions']
        if action_seconds.get(item['action'], 0.0) < DURATION_MISSING_THRESHOLD
    ]

    return {
        'clipId': clip['id'],
        'effectiveSeconds': effective_seconds,
        'effectiveRatio': effective_ratio,
        'maxIdleGap': max_idle_gap,
        'actionSeconds': action_seconds,
        'missingActions': missing_actions,
        'durationMet': float(clip['actualMinutes']) >= float(rule['minMinutes']) - EPSILON,
        'ratioMet': effective_ratio >= float(rule['minEffectiveRatio']) - EPSILON,
        'idleMet': max_idle_gap['length'] <= float(rule['maxIdleSec']) + EPSILON,
    }


def detect_clip_findings(clip: dict, rule: dict) -> list[dict]:
    evaluation = evaluate_clip(clip, rule)
    duration = float(clip['clipDuration'])
    actual_minutes = float(clip['actualMinutes'])
    min_minutes = float(rule['minMinutes'])
    min_ratio = float(rule['minEffectiveRatio'])
    max_idle = float(rule['maxIdleSec'])
    drafts: list[dict] = []

    def base(**overrides) -> dict:
        data = {
            'clipId': clip['id'],
            'ruleClause': rule['clause'],
        }
        data.update(overrides)
        return data

    if evaluation['effectiveSeconds'] < DURATION_MISSING_THRESHOLD - EPSILON:
        labels = '、'.join(item['label'] for item in rule['requiredActions'])
        drafts.append(
            base(
                type='no_service',
                severity='high',
                title='未识别到约定服务动作',
                evidence=(
                    f'全片识别到的有效服务动作仅 {fmt(evaluation["effectiveSeconds"])} 秒，'
                    f'低于 1.5 秒的识别下限，服务过程未体现“{labels}”等约定动作。'
                ),
                evidenceStart=0.0,
                evidenceEnd=duration,
                focusSec=0.0,
                metrics={
                    '有效动作秒数': js_round_1(evaluation['effectiveSeconds']),
                    '实际服务时长': clip['actualMinutes'],
                },
            )
        )
    else:
        if not evaluation['durationMet']:
            gap = min_minutes - actual_minutes
            high = actual_minutes < min_minutes * 0.7 - EPSILON
            drafts.append(
                base(
                    type='short_duration',
                    severity='high' if high else 'medium',
                    title='实际服务时长不足',
                    evidence=(
                        f'实际服务时长 {fmt(actual_minutes)} 分钟，低于规则要求的 {fmt(min_minutes)} 分钟，'
                        f'缺口 {fmt(gap)} 分钟。'
                    ),
                    evidenceStart=0.0,
                    evidenceEnd=duration,
                    focusSec=0.0,
                    metrics={
                        '实际服务时长': clip['actualMinutes'],
                        '规则最低时长': rule['minMinutes'],
                        '时长缺口': js_round_1(gap),
                    },
                )
            )

        for item in rule['requiredActions']:
            seconds = evaluation['actionSeconds'].get(item['action'], 0.0)
            if seconds < DURATION_MISSING_THRESHOLD - EPSILON:
                core = bool(item['core'])
                drafts.append(
                    base(
                        type='missing_action',
                        severity='high' if core else 'medium',
                        title=f'{"核心动作" if core else "必备动作"}「{item["label"]}」缺失',
                        evidence=(
                            f'规则要求的{"核心" if core else ""}动作「{item["label"]}」需累计持续不少于 1.5 秒，'
                            f'本片段实际识别 {fmt(seconds)} 秒，未形成有效动作。'
                        ),
                        evidenceStart=0.0,
                        evidenceEnd=duration,
                        focusSec=0.0,
                        actionSuffix=item['action'],
                        metrics={
                            '缺失动作': item['label'],
                            '是否核心动作': '是' if core else '否',
                            '实际识别秒数': js_round_1(seconds),
                        },
                    )
                )

        ratio_low = evaluation['effectiveRatio'] < min_ratio - EPSILON
        idle_long = evaluation['maxIdleGap']['length'] > max_idle + EPSILON
        if ratio_low or idle_long:
            high = (
                evaluation['effectiveRatio'] < min_ratio * 0.5 - EPSILON
                or evaluation['maxIdleGap']['length'] > max_idle * 2 + EPSILON
            )
            use_gap_evidence = idle_long and evaluation['maxIdleGap']['length'] > 0
            evidence_start = js_round_1(evaluation['maxIdleGap']['start']) if use_gap_evidence else 0.0
            evidence_end = js_round_1(evaluation['maxIdleGap']['end']) if use_gap_evidence else duration
            ratio_pct = js_round_int(evaluation['effectiveRatio'] * 100)
            threshold_pct = js_round_int(min_ratio * 100)
            if use_gap_evidence:
                evidence = (
                    f'连续 {fmt(evaluation["maxIdleGap"]["length"])} 秒'
                    f'（{fmt_clock(evaluation["maxIdleGap"]["start"])}–{fmt_clock(evaluation["maxIdleGap"]["end"])}）'
                    f'未识别到有效服务动作，超过 {rule["maxIdleSec"]} 秒空档上限；'
                    f'全片有效动作占比 {ratio_pct}%，规则下限 {threshold_pct}%。'
                )
            else:
                evidence = (
                    f'全片有效服务动作 {fmt(evaluation["effectiveSeconds"])} 秒，占比 {ratio_pct}%，'
                    f'低于规则要求的 {threshold_pct}%，服务过程呈现长时间摆位或空站特征。'
                )
            drafts.append(
                base(
                    type='suspected_posing',
                    severity='high' if high else 'medium',
                    title='疑似摆拍：长时间无有效动作' if use_gap_evidence else '疑似摆拍：有效动作覆盖不足',
                    evidence=evidence,
                    evidenceStart=evidence_start,
                    evidenceEnd=evidence_end,
                    focusSec=evidence_start,
                    metrics={
                        '有效动作占比': f'{ratio_pct}%',
                        '规则占比下限': f'{threshold_pct}%',
                        '最长连续空档': js_round_1(evaluation['maxIdleGap']['length']),
                        '空档上限': rule['maxIdleSec'],
                    },
                )
            )

    return drafts


def detect_findings(clips: list[dict], rules: list[dict]) -> list[dict]:
    rule_map = {rule['serviceId']: rule for rule in rules}
    start_by_clip = {clip['id']: clip['serviceStart'] for clip in clips}
    findings: list[dict] = []
    for clip in clips:
        rule = rule_map.get(clip['serviceId'])
        if not rule:
            continue
        findings.extend(detect_clip_findings(clip, rule))

    type_rank = {clue_type: index for index, clue_type in enumerate(CLUE_TYPE_ORDER)}
    findings.sort(key=lambda item: type_rank[item['type']])
    findings.sort(key=lambda item: item['focusSec'])
    findings.sort(key=lambda item: start_by_clip.get(item['clipId'], ''), reverse=True)
    return [{**finding, 'code': index} for index, finding in enumerate(findings)]


def transition_disposition(review: str, rectification: str | None, action: str, now: str) -> dict | None:
    if review == 'pending':
        if action == 'confirm':
            return {'review': 'confirmed', 'rectification': 'pending', 'updatedAt': now}
        if action == 'dismiss':
            return {'review': 'dismissed', 'rectification': None, 'updatedAt': now}
        return None
    if review == 'confirmed':
        if action == 'start_rectify' and rectification == 'pending':
            return {'review': 'confirmed', 'rectification': 'in_progress', 'updatedAt': now}
        if action == 'close_rectify' and rectification == 'in_progress':
            return {'review': 'confirmed', 'rectification': 'closed', 'updatedAt': now}
        return None
    return None


def available_disposition_actions(review: str, rectification: str | None) -> list[str]:
    if review == 'pending':
        return ['confirm', 'dismiss']
    if review == 'confirmed' and rectification == 'pending':
        return ['start_rectify']
    if review == 'confirmed' and rectification == 'in_progress':
        return ['close_rectify']
    return []


def compliance_from_findings(findings: list[dict]) -> str:
    active = [item for item in findings if item.get('review', 'pending') != 'dismissed']
    if any(item.get('severity') == 'high' for item in active):
        return 'violation'
    if active:
        return 'suspect'
    return 'compliant'


def active_findings_of(findings: list[dict], clip_id: str | None = None) -> list[dict]:
    return [
        item
        for item in findings
        if item.get('review', 'pending') != 'dismissed'
        and (clip_id is None or item['clipId'] == clip_id)
    ]
