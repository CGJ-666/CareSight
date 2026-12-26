import locale

from .compliance import CLUE_TYPE_ORDER, compliance_from_findings
from .periods import add_days, diff_days, previous_period

_COLLATE_READY = False
for _locale_name in ('Chinese_China.936', 'zh_CN.UTF-8', 'Chinese_China.65001'):
    try:
        locale.setlocale(locale.LC_COLLATE, _locale_name)
        _COLLATE_READY = True
        break
    except locale.Error:
        continue


def _zh_collation_key(text: str) -> str:
    if _COLLATE_READY:
        return locale.strxfrm(text)
    return text


CLUE_TYPE_LABEL = {
    'no_service': '未服务',
    'short_duration': '服务时长不足',
    'missing_action': '动作缺失',
    'suspected_posing': '疑似摆拍',
}


def empty_clue_counts() -> dict:
    return {'no_service': 0, 'short_duration': 0, 'missing_action': 0, 'suspected_posing': 0}


def count_clues_by_type(findings: list[dict], include_dismissed: bool = False) -> dict:
    counts = empty_clue_counts()
    for finding in findings:
        if not include_dismissed and finding.get('review', 'pending') == 'dismissed':
            continue
        counts[finding['type']] += 1
    return counts


def compute_metrics(clips: list[dict], effective_findings: list[dict]) -> dict:
    clip_ids = {clip['id'] for clip in clips}
    relevant = [finding for finding in effective_findings if finding['clipId'] in clip_ids]
    active = [finding for finding in relevant if finding.get('review', 'pending') != 'dismissed']

    compliant_count = 0
    suspect_count = 0
    violation_count = 0
    for clip in clips:
        clip_active = [finding for finding in active if finding['clipId'] == clip['id']]
        status = compliance_from_findings(clip_active)
        if status == 'compliant':
            compliant_count += 1
        elif status == 'suspect':
            suspect_count += 1
        else:
            violation_count += 1

    clip_count = len(clips)
    clue_counts = count_clues_by_type(active)
    pending_review = 0
    confirmed_count = 0
    rectification = {'pending': 0, 'in_progress': 0, 'closed': 0}
    for finding in active:
        review = finding.get('review', 'pending')
        if review == 'pending':
            pending_review += 1
        if review == 'confirmed':
            confirmed_count += 1
            rectify = finding.get('rectification')
            if rectify == 'pending':
                rectification['pending'] += 1
            elif rectify == 'in_progress':
                rectification['in_progress'] += 1
            elif rectify == 'closed':
                rectification['closed'] += 1
    rectification_total = rectification['pending'] + rectification['in_progress'] + rectification['closed']

    return {
        'clipCount': clip_count,
        'compliantCount': compliant_count,
        'suspectCount': suspect_count,
        'violationCount': violation_count,
        'complianceRate': compliant_count / clip_count if clip_count > 0 else None,
        'activeClueCount': len(active),
        'clueCounts': clue_counts,
        'pendingReview': pending_review,
        'confirmedCount': confirmed_count,
        'rectification': rectification,
        'rectificationTotal': rectification_total,
        'rectifyRate': rectification['closed'] / rectification_total if rectification_total > 0 else None,
    }


def resolve_rectify_ledger(metrics: dict) -> dict:
    if metrics['pendingReview'] > 0:
        return {'key': 'review', 'label': '待核查'}
    if metrics['rectification']['pending'] > 0:
        return {'key': 'pending', 'label': '待整改'}
    if metrics['rectification']['in_progress'] > 0:
        return {'key': 'in_progress', 'label': '整改中'}
    if metrics['rectification']['closed'] > 0:
        return {'key': 'closed', 'label': '已整改'}
    return {'key': 'none', 'label': '无需整改'}


def build_institution_rows(clips: list[dict], effective_findings: list[dict], institutions: list[dict]) -> list[dict]:
    rows: list[dict] = []
    for institution in institutions:
        institution_clips = [clip for clip in clips if clip['institutionId'] == institution['id']]
        if not institution_clips:
            continue
        metrics = compute_metrics(institution_clips, effective_findings)
        ledger = resolve_rectify_ledger(metrics)
        rows.append(
            {
                'institutionId': institution['id'],
                'institutionName': institution['name'],
                'institutionShortName': institution['shortName'],
                'district': institution['district'],
                'rectifyKey': ledger['key'],
                'rectifyLabel': ledger['label'],
                **metrics,
            }
        )
    return rows


def _format_short_date(date_str: str) -> str:
    return date_str[5:]


def _format_date_dot(date_str: str) -> str:
    return date_str.replace('-', '.')


def build_trend(
    clips: list[dict],
    effective_findings: list[dict],
    from_date: str,
    to_date: str,
    buckets: int = 7,
) -> list[dict]:
    total_days = diff_days(from_date, to_date) + 1
    if total_days <= 0:
        return []
    bucket_count = max(1, min(buckets, total_days))
    points: list[dict] = []
    for index in range(bucket_count):
        start_offset = (index * total_days) // bucket_count
        end_offset = ((index + 1) * total_days) // bucket_count - 1
        bucket_from = add_days(from_date, start_offset)
        bucket_to = add_days(from_date, end_offset)
        bucket_clips = [
            clip
            for clip in clips
            if bucket_from <= clip['serviceStart'][:10] <= bucket_to
        ]
        metrics = compute_metrics(bucket_clips, effective_findings)
        if bucket_count <= 7 and total_days <= 7:
            label = _format_short_date(bucket_from)
        else:
            label = _format_date_dot(_format_short_date(bucket_from))
        points.append(
            {
                'key': f'{bucket_from}_{bucket_to}',
                'label': label,
                'from': bucket_from,
                'to': bucket_to,
                'clipCount': metrics['clipCount'],
                'compliantCount': metrics['compliantCount'],
                'complianceRate': metrics['complianceRate'],
                'activeClueCount': metrics['activeClueCount'],
            }
        )
    return points


def build_distribution(metrics: dict) -> list[dict]:
    total = metrics['activeClueCount']
    return [
        {
            'type': clue_type,
            'label': CLUE_TYPE_LABEL[clue_type],
            'count': metrics['clueCounts'][clue_type],
            'ratio': metrics['clueCounts'][clue_type] / total if total > 0 else 0,
        }
        for clue_type in CLUE_TYPE_ORDER
    ]


def clips_between(clips: list[dict], from_date: str, to_date: str) -> list[dict]:
    return [
        clip
        for clip in clips
        if from_date <= clip['serviceStart'][:10] <= to_date
    ]


def compare_period_metrics(clips: list[dict], effective_findings: list[dict], from_date: str, to_date: str) -> dict:
    previous_from, previous_to = previous_period(from_date, to_date)
    return {
        'from': from_date,
        'to': to_date,
        'current': compute_metrics(clips_between(clips, from_date, to_date), effective_findings),
        'previousFrom': previous_from,
        'previousTo': previous_to,
        'previous': compute_metrics(clips_between(clips, previous_from, previous_to), effective_findings),
    }


def rank_institution_rows(rows: list[dict]) -> list[dict]:
    return sorted(
        rows,
        key=lambda row: (
            -(row['complianceRate'] if row['complianceRate'] is not None else -1),
            -row['clipCount'],
            _zh_collation_key(row['institutionName']),
        ),
    )


def recent_pending_clues(effective_findings: list[dict], clips: list[dict], limit: int = 6) -> list[dict]:
    clip_map = {clip['id']: clip for clip in clips}
    type_rank = {clue_type: index for index, clue_type in enumerate(CLUE_TYPE_ORDER)}
    pending = [finding for finding in effective_findings if finding.get('review', 'pending') == 'pending']
    pending.sort(key=lambda finding: type_rank[finding['type']])
    pending.sort(key=lambda finding: clip_map.get(finding['clipId'], {}).get('serviceStart', ''), reverse=True)
    return pending[:limit]
