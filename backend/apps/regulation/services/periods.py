import calendar
import re
from datetime import date, timedelta

from django.conf import settings

PRESETS = ['7d', '30d', 'month', 'week', 'custom']
PERIOD_PRESET_LABEL = {
    '7d': '近 7 天',
    '30d': '近 30 天',
    'month': '本月',
    'week': '本周',
    'custom': '自定义周期',
}
DATE_PATTERN = re.compile(r'^\d{4}-\d{2}-\d{2}$')


def cutoff_date() -> str:
    return settings.DATA_CUTOFF_DATE


def is_valid_date(value) -> bool:
    if not isinstance(value, str) or not DATE_PATTERN.match(value):
        return False
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        return False
    return parsed.isoformat() == value


def add_days(date_str: str, days: int) -> str:
    parsed = date.fromisoformat(date_str)
    return (parsed + timedelta(days=days)).isoformat()


def diff_days(from_date: str, to_date: str) -> int:
    start = date.fromisoformat(from_date)
    end = date.fromisoformat(to_date)
    return (end - start).days


def _default_selection() -> dict:
    return {'preset': '30d', 'from': '', 'to': ''}


def resolve_period(selection: dict | None = None) -> dict:
    selection = selection or {}
    preset = selection.get('preset') or '30d'
    if preset not in PRESETS:
        preset = '30d'
    today = cutoff_date()

    if preset == 'custom':
        from_date = selection.get('from') or ''
        to_date = selection.get('to') or ''
        if not (is_valid_date(from_date) and is_valid_date(to_date) and from_date <= to_date):
            return resolve_period(_default_selection())
        return {
            'preset': 'custom',
            'from': from_date,
            'to': to_date,
            'label': PERIOD_PRESET_LABEL['custom'],
            'rangeLabel': f'{from_date} 至 {to_date}',
        }

    from_date = add_days(today, -29)
    to_date = today
    if preset == '7d':
        from_date = add_days(today, -6)
    elif preset == 'month':
        from_date = f'{today[:8]}01'
    elif preset == 'week':
        cutoff = date.fromisoformat(today)
        from_date = add_days(today, -cutoff.weekday())

    return {
        'preset': preset,
        'from': from_date,
        'to': to_date,
        'label': PERIOD_PRESET_LABEL[preset],
        'rangeLabel': f'{from_date} 至 {to_date}',
    }


def parse_period_params(params) -> dict:
    raw_preset = params.get('period') or '30d'
    if raw_preset not in PRESETS:
        return resolve_period(_default_selection())
    if raw_preset == 'custom':
        from_date = params.get('from') or ''
        to_date = params.get('to') or ''
        if not (is_valid_date(from_date) and is_valid_date(to_date) and from_date <= to_date):
            return resolve_period(_default_selection())
        return resolve_period({'preset': 'custom', 'from': from_date, 'to': to_date})
    return resolve_period({'preset': raw_preset, 'from': '', 'to': ''})


def previous_period(from_date: str, to_date: str) -> tuple[str, str]:
    span_days = max(1, diff_days(from_date, to_date) + 1)
    previous_to = add_days(from_date, -1)
    previous_from = add_days(previous_to, -(span_days - 1))
    return previous_from, previous_to


__all__ = [
    'PRESETS',
    'PERIOD_PRESET_LABEL',
    'cutoff_date',
    'is_valid_date',
    'add_days',
    'diff_days',
    'resolve_period',
    'parse_period_params',
    'previous_period',
]
