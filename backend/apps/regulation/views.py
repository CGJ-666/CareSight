import logging
import math
from urllib.parse import quote

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ParseError
from rest_framework.response import Response
from rest_framework.views import exception_handler

from .models import Caregiver, Clue, ClueActionLog, Elder, Institution, ServiceClip, ServiceItem
from .serializers import (
    catalog_lookup,
    clip_to_service_dict,
    default_clip_id,
    format_dt,
    meta_payload,
    serialize_clip_detail,
    serialize_clip_summary,
    serialize_clue_dto,
    serialize_clue_effective,
)
from .services.compliance import (
    CLUE_TYPE_ORDER,
    DISPOSITION_ACTION_LABEL,
    available_disposition_actions,
    compliance_from_findings,
    transition_disposition,
)
from .services.ledger import (
    build_distribution,
    build_institution_rows,
    build_trend,
    clips_between,
    compare_period_metrics,
    compute_metrics,
    rank_institution_rows,
    recent_pending_clues,
)
from .services.periods import add_days, is_valid_date, parse_period_params, resolve_period
from .services.reports import (
    build_detail_csv,
    build_detail_filename,
    create_report_snapshot,
)

logger = logging.getLogger(__name__)

CLUE_RELATED = (
    'clip__institution',
    'clip__caregiver',
    'clip__elder',
    'clip__service_item',
)
CLIP_RELATED = ('institution', 'caregiver', 'elder', 'service_item')
VALID_STATUSES = ('compliant', 'suspect', 'violation')
VALID_REVIEWS = ('pending', 'confirmed', 'dismissed')
VALID_RECTIFY_FILTERS = ('pending', 'in_progress', 'closed', 'none')


def _detail_text(data) -> str:
    if isinstance(data, str):
        return data
    if isinstance(data, dict):
        detail = data.get('detail')
        if detail is not None:
            return str(detail)
        message = data.get('message')
        if message is not None:
            return str(message)
        for value in data.values():
            text = _detail_text(value)
            if text:
                return text
        return ''
    if isinstance(data, (list, tuple)):
        for item in data:
            text = _detail_text(item)
            if text:
                return text
    return ''


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        logger.exception('Unhandled API exception', exc_info=exc)
        return Response({'message': '服务器内部错误'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    code = response.status_code
    data = response.data
    detail = _detail_text(data)

    if code == status.HTTP_401_UNAUTHORIZED:
        return Response({'message': '未登录或登录已过期'}, status=code)
    if code == status.HTTP_403_FORBIDDEN:
        if 'csrf' in detail.lower():
            message = 'CSRF 校验失败，请刷新页面后重试'
        else:
            message = '无权限执行该操作'
        return Response({'message': message}, status=code)
    if code == status.HTTP_404_NOT_FOUND:
        return Response({'message': detail or '请求的资源不存在'}, status=code)
    if code == status.HTTP_405_METHOD_NOT_ALLOWED:
        return Response({'message': '请求方法不允许'}, status=code)
    if code == status.HTTP_400_BAD_REQUEST:
        if isinstance(exc, ParseError) or 'JSON parse error' in detail:
            return Response({'message': '请求参数格式不正确'}, status=code)
        payload = {'message': detail or '请求参数不正确'}
        if isinstance(data, dict):
            payload['errors'] = data
        return Response(payload, status=code)

    return Response({'message': detail or '请求失败'}, status=code)


# ---------------------------------------------------------------------------
# 数据读取与 DTO 组装辅助
# ---------------------------------------------------------------------------

def _institution_dicts() -> list[dict]:
    return [
        {
            'id': item['id'],
            'name': item['name'],
            'shortName': item['short_name'],
            'district': item['district'],
        }
        for item in Institution.objects.order_by('sort_order').values(
            'id', 'name', 'short_name', 'district'
        )
    ]


def _load_clip_dicts() -> list[dict]:
    clips = ServiceClip.objects.select_related(*CLIP_RELATED).order_by('id')
    return [clip_to_service_dict(clip) for clip in clips]


def _load_clue_models() -> list[Clue]:
    return list(Clue.objects.select_related(*CLUE_RELATED).order_by('code'))


def _load_effective_findings(clue_models: list[Clue] | None = None) -> list[dict]:
    if clue_models is None:
        clue_models = _load_clue_models()
    return [serialize_clue_effective(clue) for clue in clue_models]


def _clues_by_clip(clue_models: list[Clue]) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = {}
    for clue in clue_models:
        grouped.setdefault(clue.clip_id, []).append(serialize_clue_effective(clue))
    return grouped


def _parse_pagination(request) -> tuple[int, int]:
    try:
        page = int(request.query_params.get('page', '1'))
    except (TypeError, ValueError):
        page = 1
    if page < 1:
        page = 1
    raw_size = request.query_params.get('page_size')
    page_size = 20 if str(raw_size) == '20' else 10
    return page, page_size


def _paginate_list(items: list, page: int, page_size: int) -> dict:
    count = len(items)
    total_pages = max(1, math.ceil(count / page_size))
    current_page = min(max(1, page), total_pages)
    start = (current_page - 1) * page_size
    return {
        'count': count,
        'page': current_page,
        'page_size': page_size,
        'total_pages': total_pages,
        'results': items[start:start + page_size],
    }


def _normalize_search_filters(request):
    params = request.query_params
    institution_ids = set(Institution.objects.values_list('id', flat=True))
    caregiver_map = {
        item['id']: item
        for item in Caregiver.objects.values('id', 'institution_id')
    }
    service_ids = set(ServiceItem.objects.values_list('id', flat=True))

    institution_id = params.get('inst') or ''
    if institution_id not in institution_ids:
        institution_id = ''

    caregiver_id = params.get('cg') or ''
    if caregiver_id in caregiver_map:
        if institution_id and caregiver_map[caregiver_id]['institution_id'] != institution_id:
            caregiver_id = ''
    else:
        caregiver_id = ''

    elder = (params.get('elder') or '').strip()[:30]
    date_from = params.get('from') or ''
    if not is_valid_date(date_from):
        date_from = ''
    date_to = params.get('to') or ''
    if not is_valid_date(date_to):
        date_to = ''
    if date_from and date_to and date_from > date_to:
        return None, '开始日期不能晚于结束日期'

    service_id = params.get('svc') or ''
    if service_id not in service_ids:
        service_id = ''

    status_value = params.get('status') or ''
    if status_value not in VALID_STATUSES:
        status_value = ''

    return {
        'institutionId': institution_id,
        'caregiverId': caregiver_id,
        'elder': elder,
        'dateFrom': date_from,
        'dateTo': date_to,
        'serviceId': service_id,
        'status': status_value,
    }, None


def _build_snapshot(period: dict) -> tuple[dict, list[dict], list[dict], list[dict]]:
    clip_dicts = _load_clip_dicts()
    clue_models = _load_clue_models()
    findings = _load_effective_findings(clue_models)
    period_clips = clips_between(clip_dicts, period['from'], period['to'])
    metrics = compute_metrics(period_clips, findings)
    rows = build_institution_rows(period_clips, findings, _institution_dicts())
    distribution = build_distribution(metrics)
    snapshot = {
        'period': period,
        'clipIds': [clip['id'] for clip in period_clips],
        'metrics': metrics,
        'rows': rows,
        'trend': build_trend(period_clips, findings, period['from'], period['to'], 7),
        'distribution': distribution,
    }
    return snapshot, clip_dicts, clue_models, findings


# ---------------------------------------------------------------------------
# 元数据
# ---------------------------------------------------------------------------

@api_view(['GET'])
def meta_view(request):
    return Response(meta_payload())


# ---------------------------------------------------------------------------
# 监管总览
# ---------------------------------------------------------------------------

@api_view(['GET'])
def overview_view(request):
    period = resolve_period({'preset': '30d', 'from': '', 'to': ''})
    snapshot, clip_dicts, clue_models, findings = _build_snapshot(period)
    period_clips = clips_between(clip_dicts, period['from'], period['to'])
    momentum_from = add_days(period['to'], -6)
    momentum = compare_period_metrics(clip_dicts, findings, momentum_from, period['to'])
    ranking = rank_institution_rows(snapshot['rows'])
    recent = recent_pending_clues(findings, clip_dicts, 5)
    clue_by_id = {str(clue.code): clue for clue in clue_models}
    recent_dtos = [
        serialize_clue_dto(clue_by_id[item['id']])
        for item in recent
        if item['id'] in clue_by_id
    ]
    service_types = {clip['serviceId'] for clip in period_clips}
    return Response(
        {
            'period': period,
            'metrics': snapshot['metrics'],
            'institutionCount': len(snapshot['rows']),
            'serviceTypeCount': len(service_types),
            'momentum': momentum,
            'trend': snapshot['trend'],
            'distribution': snapshot['distribution'],
            'ranking': ranking,
            'recentPendingClues': recent_dtos,
        }
    )


# ---------------------------------------------------------------------------
# 监管台账、机构明细、报表与导出
# ---------------------------------------------------------------------------

@api_view(['GET'])
def ledger_view(request):
    period = parse_period_params(request.query_params)
    snapshot, clip_dicts, _clue_models, findings = _build_snapshot(period)
    comparison = compare_period_metrics(clip_dicts, findings, period['from'], period['to'])
    page, page_size = _parse_pagination(request)
    rows_page = _paginate_list(snapshot['rows'], page, page_size)
    return Response(
        {
            'period': period,
            'metrics': snapshot['metrics'],
            'comparison': comparison,
            'rows': rows_page,
        }
    )


@api_view(['GET'])
def institution_clips_view(request, institution_id: str):
    if not Institution.objects.filter(id=institution_id).exists():
        return Response({'message': '机构不存在'}, status=status.HTTP_404_NOT_FOUND)
    period = parse_period_params(request.query_params)
    clips = list(
        ServiceClip.objects.select_related(*CLIP_RELATED)
        .filter(institution_id=institution_id)
        .order_by('id')
    )
    clue_models = _load_clue_models()
    clues_map = _clues_by_clip(clue_models)
    selected = []
    for clip in clips:
        service = clip_to_service_dict(clip)
        if period['from'] <= service['serviceStart'][:10] <= period['to']:
            selected.append(clip)
    selected.sort(key=lambda clip: format_dt(clip.service_start) or '', reverse=True)
    results = [
        serialize_clip_summary(clip, clues_map.get(clip.id, []))
        for clip in selected
    ]
    return Response({'results': results})


@api_view(['GET'])
def ledger_report_view(request):
    period = parse_period_params(request.query_params)
    snapshot, _clip_dicts, _clue_models, _findings = _build_snapshot(period)
    generated_at = timezone.localtime(timezone.now()).strftime('%Y-%m-%d %H:%M')
    report = create_report_snapshot(snapshot, generated_at)
    return Response(report)


@api_view(['GET'])
def ledger_export_view(request):
    period = parse_period_params(request.query_params)
    snapshot, clip_dicts, _clue_models, findings = _build_snapshot(period)
    period_clips = clips_between(clip_dicts, period['from'], period['to'])
    csv_text = build_detail_csv(period_clips, findings, catalog_lookup())
    filename = build_detail_filename(period['from'], period['to'])
    response = HttpResponse(csv_text, content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = f"attachment; filename*=UTF-8''{quote(filename)}"
    return response


# ---------------------------------------------------------------------------
# 服务检索与回放
# ---------------------------------------------------------------------------

@api_view(['GET'])
def clips_list_view(request):
    filters, error = _normalize_search_filters(request)
    if error:
        return Response({'message': error}, status=status.HTTP_400_BAD_REQUEST)

    clip_models = list(ServiceClip.objects.select_related(*CLIP_RELATED).order_by('id'))
    clue_models = _load_clue_models()
    clues_map = _clues_by_clip(clue_models)
    elder_map = {item['id']: item['name'] for item in Elder.objects.values('id', 'name')}

    filtered = []
    for clip in clip_models:
        service = clip_to_service_dict(clip)
        if filters['institutionId'] and clip.institution_id != filters['institutionId']:
            continue
        if filters['caregiverId'] and clip.caregiver_id != filters['caregiverId']:
            continue
        if filters['serviceId'] and clip.service_item_id != filters['serviceId']:
            continue
        if filters['elder']:
            elder_name = elder_map.get(clip.elder_id, '')
            if filters['elder'].lower() not in elder_name.lower():
                continue
        service_date = service['serviceStart'][:10]
        if filters['dateFrom'] and service_date < filters['dateFrom']:
            continue
        if filters['dateTo'] and service_date > filters['dateTo']:
            continue
        clip_findings = clues_map.get(clip.id, [])
        if filters['status']:
            status_value = compliance_from_findings(clip_findings)
            if status_value != filters['status']:
                continue
        filtered.append(clip)

    filtered.sort(key=lambda clip: format_dt(clip.service_start) or '', reverse=True)
    summaries = [
        serialize_clip_summary(clip, clues_map.get(clip.id, []))
        for clip in filtered
    ]
    page, page_size = _parse_pagination(request)
    return Response(_paginate_list(summaries, page, page_size))


@api_view(['GET'])
def clips_options_view(request):
    clip_models = list(ServiceClip.objects.select_related(*CLIP_RELATED).order_by('id'))
    clue_models = _load_clue_models()
    clues_map = _clues_by_clip(clue_models)
    ordered = sorted(clip_models, key=lambda clip: format_dt(clip.service_start) or '', reverse=True)
    results = [
        serialize_clip_summary(clip, clues_map.get(clip.id, []))
        for clip in ordered
    ]
    return Response({'defaultClipId': default_clip_id(), 'results': results})


@api_view(['GET'])
def clip_detail_view(request, clip_id: str):
    clip = (
        ServiceClip.objects.select_related(
            'institution', 'caregiver', 'elder', 'service_item', 'service_item__rule'
        )
        .filter(id=clip_id)
        .first()
    )
    if clip is None:
        return Response({'message': '服务片段不存在'}, status=status.HTTP_404_NOT_FOUND)
    clue_models = list(
        Clue.objects.select_related(*CLUE_RELATED).filter(clip_id=clip_id).order_by('code')
    )
    return Response(serialize_clip_detail(clip, clue_models))


# ---------------------------------------------------------------------------
# 疑点线索
# ---------------------------------------------------------------------------

@api_view(['GET'])
def clues_list_view(request):
    params = request.query_params
    all_clues = _load_clue_models()

    counts = {clue_type: 0 for clue_type in CLUE_TYPE_ORDER}
    for clue in all_clues:
        if clue.review_status != 'dismissed':
            counts[clue.type] += 1

    institution_ids = set(Institution.objects.values_list('id', flat=True))
    clue_type = params.get('type') or ''
    if clue_type not in CLUE_TYPE_ORDER:
        clue_type = ''
    institution = params.get('institution') or ''
    if institution not in institution_ids:
        institution = ''
    clip_filter = (params.get('clip') or '').strip()
    review = params.get('review') or ''
    if review not in VALID_REVIEWS:
        review = ''
    rectify = params.get('rectify') or ''
    if rectify not in VALID_RECTIFY_FILTERS:
        rectify = ''
    date_from = params.get('from') or ''
    if not is_valid_date(date_from):
        date_from = ''
    date_to = params.get('to') or ''
    if not is_valid_date(date_to):
        date_to = ''
    if date_from and date_to and date_from > date_to:
        return Response({'message': '开始日期不能晚于结束日期'}, status=status.HTTP_400_BAD_REQUEST)
    keyword = (params.get('keyword') or '').strip()
    keyword_lower = keyword.lower()

    filtered = []
    for clue in all_clues:
        if clue_type and clue.type != clue_type:
            continue
        if institution and clue.clip.institution_id != institution:
            continue
        if clip_filter and clue.clip_id != clip_filter:
            continue
        if review and clue.review_status != review:
            continue
        if rectify == 'none':
            if clue.rectify_status is not None:
                continue
        elif rectify and clue.rectify_status != rectify:
            continue
        service_date = format_dt(clue.clip.service_start)[:10]
        if date_from and service_date < date_from:
            continue
        if date_to and service_date > date_to:
            continue
        if keyword:
            elder_name = clue.clip.elder.name.lower()
            if str(clue.code) != keyword and keyword_lower not in elder_name:
                continue
        filtered.append(clue)

    type_rank = {item: index for index, item in enumerate(CLUE_TYPE_ORDER)}
    filtered.sort(key=lambda clue: clue.code)
    filtered.sort(key=lambda clue: type_rank[clue.type])
    filtered.sort(key=lambda clue: float(clue.focus_sec))
    filtered.sort(key=lambda clue: format_dt(clue.clip.service_start) or '', reverse=True)

    page, page_size = _parse_pagination(request)
    paged = _paginate_list(filtered, page, page_size)
    return Response(
        {
            'counts': counts,
            'count': paged['count'],
            'page': paged['page'],
            'page_size': paged['page_size'],
            'total_pages': paged['total_pages'],
            'results': [serialize_clue_dto(clue) for clue in paged['results']],
        }
    )


@api_view(['POST'])
def clue_disposition_view(request, clue_id: str):
    if not clue_id.isdigit():
        return Response({'message': '线索不存在'}, status=status.HTTP_404_NOT_FOUND)
    code = int(clue_id)
    payload = request.data if isinstance(request.data, dict) else {}
    action = payload.get('action')
    if not isinstance(action, str) or action not in DISPOSITION_ACTION_LABEL:
        return Response({'message': '非法操作'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        try:
            clue = Clue.objects.select_for_update().get(code=code)
        except Clue.DoesNotExist:
            return Response({'message': '线索不存在'}, status=status.HTTP_404_NOT_FOUND)

        now = timezone.localtime(timezone.now()).strftime('%Y-%m-%d %H:%M')
        next_state = transition_disposition(clue.review_status, clue.rectify_status, action, now)
        if next_state is None:
            return Response(
                {'message': '当前状态不允许该操作'},
                status=status.HTTP_409_CONFLICT,
            )

        from_review = clue.review_status
        from_rectify = clue.rectify_status
        clue.review_status = next_state['review']
        clue.rectify_status = next_state['rectification']
        clue.updated_at = timezone.now()
        clue.updated_by = request.user
        clue.save(update_fields=['review_status', 'rectify_status', 'updated_at', 'updated_by'])
        ClueActionLog.objects.create(
            clue=clue,
            action=action,
            from_review=from_review,
            from_rectify=from_rectify,
            to_review=next_state['review'],
            to_rectify=next_state['rectification'],
            actor=request.user,
        )
        updated = Clue.objects.select_related(*CLUE_RELATED).get(pk=clue.pk)
        dto = serialize_clue_dto(updated)

    return Response(dto)
