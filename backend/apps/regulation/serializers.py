from django.utils import timezone

from .models import Caregiver, Elder, Institution, ServiceClip, ServiceItem
from .services.compliance import (
    CLUE_TYPE_ORDER,
    available_disposition_actions,
    compliance_from_findings,
    evaluate_clip,
)

TYPE_RANK = {clue_type: index for index, clue_type in enumerate(CLUE_TYPE_ORDER)}


def format_dt(value) -> str | None:
    if value is None:
        return None
    if timezone.is_aware(value):
        value = timezone.localtime(value)
    return value.strftime('%Y-%m-%d %H:%M')


def clip_to_service_dict(clip: ServiceClip) -> dict:
    return {
        'id': clip.id,
        'institutionId': clip.institution_id,
        'caregiverId': clip.caregiver_id,
        'elderId': clip.elder_id,
        'serviceId': clip.service_item_id,
        'sceneType': clip.scene_type,
        'serviceStart': format_dt(clip.service_start),
        'actualMinutes': float(clip.actual_minutes),
        'clipDuration': float(clip.clip_duration),
        'frames': clip.frames,
        'actions': clip.actions,
        'scene': clip.scene,
    }


def rule_to_dict(rule) -> dict:
    required_actions = list(rule.required_actions.all())
    return {
        'serviceId': rule.service_item_id,
        'requiredActions': [
            {'action': item.action_code, 'label': item.label, 'core': bool(item.is_core)}
            for item in required_actions
        ],
        'minMinutes': float(rule.min_minutes),
        'minEffectiveRatio': float(rule.min_effective_ratio),
        'maxIdleSec': int(rule.max_idle_sec),
        'clause': rule.clause,
    }


def serialize_clue_effective(clue) -> dict:
    return {
        'id': str(clue.code),
        'clipId': clue.clip_id,
        'type': clue.type,
        'severity': clue.severity,
        'title': clue.title,
        'ruleClause': clue.rule_clause,
        'evidence': clue.evidence,
        'evidenceStart': float(clue.evidence_start),
        'evidenceEnd': float(clue.evidence_end),
        'focusSec': float(clue.focus_sec),
        'metrics': clue.metrics or {},
        'review': clue.review_status,
        'rectification': clue.rectify_status,
        'updatedAt': format_dt(clue.updated_at),
    }


def serialize_clue_dto(clue) -> dict:
    clip = clue.clip
    return {
        'id': str(clue.code),
        'clipId': clip.id,
        'type': clue.type,
        'severity': clue.severity,
        'title': clue.title,
        'ruleClause': clue.rule_clause,
        'evidence': clue.evidence,
        'evidenceStart': float(clue.evidence_start),
        'evidenceEnd': float(clue.evidence_end),
        'focusSec': float(clue.focus_sec),
        'metrics': clue.metrics or {},
        'review': clue.review_status,
        'rectification': clue.rectify_status,
        'updatedAt': format_dt(clue.updated_at),
        'availableActions': available_disposition_actions(clue.review_status, clue.rectify_status),
        'clip': {
            'serviceStart': format_dt(clip.service_start),
            'institutionId': clip.institution_id,
            'institutionName': clip.institution.name,
            'institutionShortName': clip.institution.short_name,
            'caregiverId': clip.caregiver_id,
            'caregiverName': clip.caregiver.name,
            'elderId': clip.elder_id,
            'elderName': clip.elder.name,
            'elderCareLevel': clip.elder.care_level,
            'serviceId': clip.service_item_id,
            'serviceName': clip.service_item.name,
            'serviceShortName': clip.service_item.short_name,
            'actualMinutes': float(clip.actual_minutes),
            'clipDuration': float(clip.clip_duration),
        },
    }


def serialize_clip_summary(clip: ServiceClip, clues_effective: list[dict]) -> dict:
    active = sorted(
        [item for item in clues_effective if item.get('review') != 'dismissed'],
        key=lambda item: (TYPE_RANK[item['type']], str(item['id'])),
    )
    active_clues = [
        {
            'id': str(item['id']),
            'type': item['type'],
            'title': item['title'],
            'focusSec': item['focusSec'],
        }
        for item in active
    ]
    return {
        'id': clip.id,
        'institutionId': clip.institution_id,
        'institutionName': clip.institution.name,
        'institutionShortName': clip.institution.short_name,
        'district': clip.institution.district,
        'caregiverId': clip.caregiver_id,
        'caregiverName': clip.caregiver.name,
        'elderId': clip.elder_id,
        'elderName': clip.elder.name,
        'elderCareLevel': clip.elder.care_level,
        'serviceId': clip.service_item_id,
        'serviceName': clip.service_item.name,
        'serviceShortName': clip.service_item.short_name,
        'sceneType': clip.scene_type,
        'serviceStart': format_dt(clip.service_start),
        'actualMinutes': float(clip.actual_minutes),
        'clipDuration': float(clip.clip_duration),
        'effectiveStatus': compliance_from_findings(clues_effective),
        'activeClueCount': len(active),
        'activeClues': active_clues,
        'hasAnyClue': len(clues_effective) > 0,
    }


def serialize_clip_detail(clip: ServiceClip, clue_models: list) -> dict:
    service_clip = clip_to_service_dict(clip)
    rule = rule_to_dict(clip.service_item.rule)
    evaluation = evaluate_clip(service_clip, rule)
    return {
        'clip': service_clip,
        'context': {
            'institutionName': clip.institution.name,
            'institutionShortName': clip.institution.short_name,
            'caregiverName': clip.caregiver.name,
            'caregiverTitle': clip.caregiver.title,
            'elderName': clip.elder.name,
            'elderCareLevel': clip.elder.care_level,
            'elderGender': clip.elder.gender,
            'elderAge': clip.elder.age,
            'serviceName': clip.service_item.name,
            'serviceShortName': clip.service_item.short_name,
        },
        'rule': rule,
        'evaluation': evaluation,
        'findings': [serialize_clue_dto(clue) for clue in clue_models],
    }


def default_clip_id() -> str:
    if ServiceClip.objects.filter(id='KP-036').exists():
        return 'KP-036'
    first = ServiceClip.objects.order_by('-service_start', '-id').values_list('id', flat=True).first()
    return first or ''


def meta_payload() -> dict:
    from django.conf import settings

    institutions = Institution.objects.order_by('sort_order').values(
        'id', 'name', 'short_name', 'district'
    )
    caregivers = Caregiver.objects.order_by('sort_order').values(
        'id', 'name', 'institution_id', 'title'
    )
    service_items = ServiceItem.objects.order_by('sort_order').values(
        'id', 'name', 'category', 'short_name'
    )
    return {
        'dataCutoff': settings.DATA_CUTOFF_NOW,
        'today': settings.DATA_CUTOFF_DATE,
        'institutions': [
            {
                'id': item['id'],
                'name': item['name'],
                'shortName': item['short_name'],
                'district': item['district'],
            }
            for item in institutions
        ],
        'caregivers': [
            {
                'id': item['id'],
                'name': item['name'],
                'institutionId': item['institution_id'],
                'title': item['title'],
            }
            for item in caregivers
        ],
        'serviceItems': [
            {
                'id': item['id'],
                'name': item['name'],
                'category': item['category'],
                'shortName': item['short_name'],
            }
            for item in service_items
        ],
        'defaultClipId': default_clip_id(),
    }


def catalog_lookup() -> dict:
    return {
        'institutions': {
            item['id']: {'id': item['id'], 'name': item['name']}
            for item in Institution.objects.values('id', 'name')
        },
        'caregivers': {
            item['id']: {'id': item['id'], 'name': item['name']}
            for item in Caregiver.objects.values('id', 'name')
        },
        'elders': {
            item['id']: {'id': item['id'], 'name': item['name']}
            for item in Elder.objects.values('id', 'name')
        },
        'serviceItems': {
            item['id']: {'id': item['id'], 'name': item['name']}
            for item in ServiceItem.objects.values('id', 'name')
        },
    }
