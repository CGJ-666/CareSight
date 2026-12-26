from .compliance import CLUE_TYPE_ORDER, compliance_from_findings, js_to_fixed
from .ledger import CLUE_TYPE_LABEL, count_clues_by_type

CSV_HEADERS = [
    '序号',
    '机构',
    '护理员',
    '老人',
    '服务项目',
    '服务开始时间',
    '实际服务时长(分钟)',
    '当前达标状态',
    '未排除疑点数',
    '未服务',
    '服务时长不足',
    '动作缺失',
    '疑似摆拍',
    '核查/整改汇总',
]

COMPLIANCE_LABEL = {
    'compliant': '合规',
    'suspect': '存疑',
    'violation': '不合规',
}


def format_percent(ratio) -> str:
    if ratio is None:
        return '—'
    return f'{js_to_fixed(ratio * 100, 1)}%'


def build_report_conclusions(snapshot: dict) -> list[str]:
    metrics = snapshot['metrics']
    rows = snapshot['rows']
    distribution = snapshot['distribution']
    period = snapshot['period']
    conclusions: list[str] = []

    if metrics['clipCount'] == 0:
        return [f'统计周期 {period["rangeLabel"]} 内未检索到服务片段，本期不形成监管评价结论。']

    conclusions.append(
        f'本期（{period["rangeLabel"]}）共纳入服务片段 {metrics["clipCount"]} 条，'
        f'当前有效达标率 {format_percent(metrics["complianceRate"])}，'
        f'其中合规 {metrics["compliantCount"]} 条、存疑 {metrics["suspectCount"]} 条、'
        f'不合规 {metrics["violationCount"]} 条。'
    )

    if metrics['activeClueCount'] == 0:
        conclusions.append('本期未发现未排除的合规疑点，服务过程总体符合项目规范。')
    else:
        top = sorted(distribution, key=lambda item: -item['count'])[0]
        top_ratio = top['count'] / metrics['activeClueCount'] if metrics['activeClueCount'] > 0 else 0
        conclusions.append(
            f'本期未排除疑点 {metrics["activeClueCount"]} 条，其中「{CLUE_TYPE_LABEL[top["type"]]}」'
            f'{top["count"]} 条，占 {format_percent(top_ratio)}，为当前主要风险类型。'
        )

    if metrics['rectificationTotal'] == 0:
        conclusions.append('本期暂无已确认的整改事项；待核查线索应尽快完成核查定性。')
    elif metrics['rectification']['closed'] == metrics['rectificationTotal']:
        conclusions.append(
            f'已确认需整改 {metrics["rectificationTotal"]} 条，均已完成整改，'
            f'整改完成率 {format_percent(metrics["rectifyRate"])}。'
        )
    else:
        remaining = metrics['rectification']['pending'] + metrics['rectification']['in_progress']
        conclusions.append(
            f'已确认需整改 {metrics["rectificationTotal"]} 条，已整改 {metrics["rectification"]["closed"]} 条，'
            f'整改完成率 {format_percent(metrics["rectifyRate"])}；仍有 {remaining} 条待整改或整改中。'
        )

    ranked = [row for row in rows if row['complianceRate'] is not None]
    ranked = sorted(ranked, key=lambda row: row['complianceRate'])
    if ranked:
        lowest = ranked[0]
        if lowest['complianceRate'] < 1:
            conclusions.append(
                f'机构维度中，「{lowest["institutionName"]}」当前有效达标率为 '
                f'{format_percent(lowest["complianceRate"])}，处于本期相对低位，'
                '建议优先复核其存疑及不合规片段。'
            )
    return conclusions


def create_report_snapshot(snapshot: dict, generated_at: str) -> dict:
    return {
        'title': '长期护理保险服务过程监管报表',
        'period': snapshot['period'],
        'generatedAt': generated_at,
        'metrics': snapshot['metrics'],
        'rows': snapshot['rows'],
        'distribution': snapshot['distribution'],
        'conclusions': build_report_conclusions(snapshot),
    }


def escape_csv_cell(value) -> str:
    text = '' if value is None else str(value)
    if any(char in text for char in ['"', ',', '\r', '\n']):
        return f'"{text.replace(chr(34), chr(34) * 2)}"'
    return text


def serialize_csv(headers: list[str], rows: list[list]) -> str:
    lines = [','.join(escape_csv_cell(cell) for cell in headers)]
    for row in rows:
        lines.append(','.join(escape_csv_cell(cell) for cell in row))
    return '\ufeff' + '\r\n'.join(lines) + '\r\n'


def summarize_disposition(clip_findings: list[dict]) -> str:
    if not clip_findings:
        return '无有效疑点'
    active = [item for item in clip_findings if item.get('review', 'pending') != 'dismissed']
    dismissed = len(clip_findings) - len(active)
    pending_review = sum(1 for item in active if item.get('review', 'pending') == 'pending')
    rectified = [item for item in active if item.get('review') == 'confirmed']
    pending_rect = sum(1 for item in rectified if item.get('rectification') == 'pending')
    in_progress = sum(1 for item in rectified if item.get('rectification') == 'in_progress')
    closed = sum(1 for item in rectified if item.get('rectification') == 'closed')
    parts: list[str] = []
    if pending_review > 0:
        parts.append(f'待核查 {pending_review}')
    if pending_rect > 0:
        parts.append(f'待整改 {pending_rect}')
    if in_progress > 0:
        parts.append(f'整改中 {in_progress}')
    if closed > 0:
        parts.append(f'已整改 {closed}')
    if dismissed > 0:
        parts.append(f'已排除 {dismissed}')
    return '；'.join(parts) if parts else '无有效疑点'


def build_detail_rows(period_clips: list[dict], effective_findings: list[dict], lookup: dict) -> list[list]:
    ordered = sorted(period_clips, key=lambda clip: clip['serviceStart'])
    rows: list[list] = []
    for index, clip in enumerate(ordered):
        all_clip_findings = [finding for finding in effective_findings if finding['clipId'] == clip['id']]
        active_clip_findings = [
            finding for finding in all_clip_findings if finding.get('review', 'pending') != 'dismissed'
        ]
        counts = count_clues_by_type(active_clip_findings)
        status = compliance_from_findings(active_clip_findings)
        institution = lookup['institutions'].get(clip['institutionId'])
        caregiver = lookup['caregivers'].get(clip['caregiverId'])
        elder = lookup['elders'].get(clip['elderId'])
        service = lookup['serviceItems'].get(clip['serviceId'])
        row = [
            index + 1,
            institution['name'] if institution else clip['institutionId'],
            caregiver['name'] if caregiver else clip['caregiverId'],
            elder['name'] if elder else clip['elderId'],
            service['name'] if service else clip['serviceId'],
            clip['serviceStart'],
            js_to_fixed(float(clip['actualMinutes']), 1),
            COMPLIANCE_LABEL[status],
            len(active_clip_findings),
            *[counts[clue_type] for clue_type in CLUE_TYPE_ORDER],
            summarize_disposition(all_clip_findings),
        ]
        rows.append(row)
    return rows


def build_detail_csv(period_clips: list[dict], effective_findings: list[dict], lookup: dict) -> str:
    return serialize_csv(CSV_HEADERS, build_detail_rows(period_clips, effective_findings, lookup))


def build_detail_filename(from_date: str, to_date: str) -> str:
    return f'长护智眼_服务明细清单_{from_date}_{to_date}.csv'
