import json
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from django.db import transaction
from django.utils import timezone

from ..models import (
    Caregiver,
    Clue,
    ClueActionLog,
    Elder,
    Institution,
    RequiredAction,
    ServiceClip,
    ServiceItem,
    ServiceRule,
)
from ..serializers import clip_to_service_dict, rule_to_dict
from .compliance import CLUE_TYPE_ORDER, detect_findings

FIXTURE_PATH = Path(__file__).resolve().parent.parent / 'fixtures' / 'demo_seed.json'
INITIAL_TIMES = ['09:10', '10:25', '11:40', '14:15', '15:30', '16:45']


def load_fixture() -> dict:
    with FIXTURE_PATH.open('r', encoding='utf-8') as handle:
        return json.load(handle)


def parse_local_datetime(value: str):
    parsed = datetime.strptime(value, '%Y-%m-%d %H:%M')
    return timezone.make_aware(parsed, timezone.get_current_timezone())


def _import_catalog(catalog: dict) -> None:
    for index, institution in enumerate(catalog['institutions']):
        Institution.objects.create(
            id=institution['id'],
            name=institution['name'],
            short_name=institution['shortName'],
            district=institution['district'],
            sort_order=index,
        )
    for index, caregiver in enumerate(catalog['caregivers']):
        Caregiver.objects.create(
            id=caregiver['id'],
            name=caregiver['name'],
            institution_id=caregiver['institutionId'],
            title=caregiver['title'],
            sort_order=index,
        )
    for index, elder in enumerate(catalog['elders']):
        Elder.objects.create(
            id=elder['id'],
            name=elder['name'],
            institution_id=elder['institutionId'],
            care_level=elder['careLevel'],
            gender=elder['gender'],
            age=elder['age'],
            sort_order=index,
        )
    for index, item in enumerate(catalog['serviceItems']):
        ServiceItem.objects.create(
            id=item['id'],
            name=item['name'],
            category=item['category'],
            short_name=item['shortName'],
            sort_order=index,
        )
    for rule in catalog['rules']:
        rule_obj = ServiceRule.objects.create(
            service_item_id=rule['serviceId'],
            min_minutes=Decimal(str(rule['minMinutes'])),
            min_effective_ratio=Decimal(str(rule['minEffectiveRatio'])),
            max_idle_sec=int(rule['maxIdleSec']),
            clause=rule['clause'],
        )
        for index, action in enumerate(rule['requiredActions']):
            RequiredAction.objects.create(
                rule=rule_obj,
                action_code=action['action'],
                label=action['label'],
                is_core=bool(action['core']),
                sort_order=index,
            )


def _import_clips(clips: list[dict]) -> None:
    for clip in clips:
        ServiceClip.objects.create(
            id=clip['id'],
            institution_id=clip['institutionId'],
            caregiver_id=clip['caregiverId'],
            elder_id=clip['elderId'],
            service_item_id=clip['serviceId'],
            scene_type=clip['sceneType'],
            service_start=parse_local_datetime(clip['serviceStart']),
            actual_minutes=Decimal(str(clip['actualMinutes'])),
            clip_duration=float(clip['clipDuration']),
            frames=clip['frames'],
            actions=clip['actions'],
            scene=clip['scene'],
        )


def build_initial_dispositions(findings: list[dict], clips: list[dict]) -> dict[int, dict]:
    clip_map = {clip['id']: clip for clip in clips}
    type_rank = {clue_type: index for index, clue_type in enumerate(CLUE_TYPE_ORDER)}
    ordered = list(findings)
    ordered.sort(key=lambda finding: str(finding['code']))
    ordered.sort(key=lambda finding: type_rank[finding['type']])
    ordered.sort(
        key=lambda finding: clip_map.get(finding['clipId'], {}).get('serviceStart', ''),
        reverse=True,
    )
    result: dict[int, dict] = {}
    for index, finding in enumerate(ordered):
        mod = index % 8
        review = 'pending'
        rectification = None
        if mod == 0:
            review = 'dismissed'
        elif mod == 1:
            review = 'confirmed'
            rectification = 'closed'
        elif mod == 2:
            review = 'confirmed'
            rectification = 'in_progress'
        elif mod == 3:
            review = 'confirmed'
            rectification = 'pending'
        service_start = clip_map.get(finding['clipId'], {}).get('serviceStart', '2026-12-24 00:00')
        service_date = service_start[:10]
        result[finding['code']] = {
            'review': review,
            'rectification': rectification,
            'updatedAt': f'{service_date} {INITIAL_TIMES[index % len(INITIAL_TIMES)]}',
        }
    return result


def _generate_clues() -> int:
    clips = list(
        ServiceClip.objects.select_related('service_item').order_by('id')
    )
    rules = []
    for rule in ServiceRule.objects.select_related('service_item').prefetch_related('required_actions'):
        rules.append(rule_to_dict(rule))
    clip_dicts = [clip_to_service_dict(clip) for clip in clips]
    findings = detect_findings(clip_dicts, rules)
    dispositions = build_initial_dispositions(findings, clip_dicts)

    clue_objects = []
    for finding in findings:
        disposition = dispositions[finding['code']]
        clue_objects.append(
            Clue(
                code=finding['code'],
                clip_id=finding['clipId'],
                type=finding['type'],
                severity=finding['severity'],
                title=finding['title'],
                rule_clause=finding['ruleClause'],
                evidence=finding['evidence'],
                evidence_start=finding['evidenceStart'],
                evidence_end=finding['evidenceEnd'],
                focus_sec=finding['focusSec'],
                metrics=finding['metrics'],
                review_status=disposition['review'],
                rectify_status=disposition['rectification'],
                updated_at=parse_local_datetime(disposition['updatedAt']),
            )
        )
    Clue.objects.bulk_create(clue_objects)
    return len(clue_objects)


def clear_business_data() -> None:
    ClueActionLog.objects.all().delete()
    Clue.objects.all().delete()
    ServiceClip.objects.all().delete()
    RequiredAction.objects.all().delete()
    ServiceRule.objects.all().delete()
    ServiceItem.objects.all().delete()
    Elder.objects.all().delete()
    Caregiver.objects.all().delete()
    Institution.objects.all().delete()


def import_demo_data() -> dict:
    fixture = load_fixture()
    with transaction.atomic():
        _import_catalog(fixture['catalog'])
        _import_clips(fixture['clips'])
        clue_count = _generate_clues()
    return {
        'institutions': len(fixture['catalog']['institutions']),
        'caregivers': len(fixture['catalog']['caregivers']),
        'elders': len(fixture['catalog']['elders']),
        'serviceItems': len(fixture['catalog']['serviceItems']),
        'clips': len(fixture['clips']),
        'clues': clue_count,
    }


def reset_demo_data() -> dict:
    with transaction.atomic():
        clear_business_data()
        fixture = load_fixture()
        _import_catalog(fixture['catalog'])
        _import_clips(fixture['clips'])
        clue_count = _generate_clues()
    return {
        'institutions': len(fixture['catalog']['institutions']),
        'caregivers': len(fixture['catalog']['caregivers']),
        'elders': len(fixture['catalog']['elders']),
        'serviceItems': len(fixture['catalog']['serviceItems']),
        'clips': len(fixture['clips']),
        'clues': clue_count,
    }
