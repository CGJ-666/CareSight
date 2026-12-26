import json
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase

from apps.accounts.models import User
from apps.regulation.models import (
    Caregiver,
    Clue,
    Elder,
    Institution,
    RequiredAction,
    ServiceClip,
    ServiceItem,
    ServiceRule,
)
from apps.regulation.services.compliance import (
    CLUE_TYPE_ORDER,
    compliance_from_findings,
)
from apps.regulation.services.ledger import (
    build_distribution,
    build_institution_rows,
    build_trend,
    clips_between,
    compare_period_metrics,
    compute_metrics,
    recent_pending_clues,
)
from apps.regulation.services.periods import (
    parse_period_params,
    resolve_period,
)
from apps.regulation.services.reports import (
    CSV_HEADERS,
    build_detail_csv,
    build_detail_filename,
    build_detail_rows,
    create_report_snapshot,
    escape_csv_cell,
    serialize_csv,
)
from apps.regulation.services.seed import build_initial_dispositions
from apps.regulation import views as api_views
from apps.regulation.serializers import catalog_lookup


class PeriodsTests(SimpleTestCase):
    def test_default_30d(self):
        period = parse_period_params({})
        self.assertEqual(period['preset'], '30d')
        self.assertEqual(period['from'], '2026-11-26')
        self.assertEqual(period['to'], '2026-12-25')
        self.assertEqual(period['label'], '近 30 天')
        self.assertEqual(period['rangeLabel'], '2026-11-26 至 2026-12-25')

    def test_preset_boundaries(self):
        self.assertEqual(
            resolve_period({'preset': '7d'}),
            {
                'preset': '7d',
                'from': '2026-12-19',
                'to': '2026-12-25',
                'label': '近 7 天',
                'rangeLabel': '2026-12-19 至 2026-12-25',
            },
        )
        month = resolve_period({'preset': 'month'})
        self.assertEqual((month['from'], month['to']), ('2026-12-01', '2026-12-25'))
        week = resolve_period({'preset': 'week'})
        self.assertEqual((week['from'], week['to']), ('2026-12-21', '2026-12-25'))

    def test_invalid_custom_falls_back_to_default(self):
        invalid = parse_period_params({'period': 'custom', 'from': '2026-12-25', 'to': '2026-12-01'})
        self.assertEqual(invalid['preset'], '30d')
        malformed = parse_period_params({'period': 'custom', 'from': 'bad', 'to': '2026-12-01'})
        self.assertEqual(malformed['preset'], '30d')
        unknown = parse_period_params({'period': 'nope'})
        self.assertEqual(unknown['preset'], '30d')
        valid = parse_period_params({'period': 'custom', 'from': '2026-12-02', 'to': '2026-12-10'})
        self.assertEqual(
            (valid['preset'], valid['from'], valid['to'], valid['label']),
            ('custom', '2026-12-02', '2026-12-10', '自定义周期'),
        )


class DemoDataAndLedgerTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_demo', '--reset', stdout=StringIO())

    def _snapshot(self, period=None):
        period = period or resolve_period({'preset': '30d'})
        snapshot, clip_dicts, clue_models, findings = api_views._build_snapshot(period)
        return period, snapshot, clip_dicts, clue_models, findings

    def test_seed_scale_and_relations(self):
        self.assertEqual(Institution.objects.count(), 6)
        self.assertEqual(Caregiver.objects.count(), 18)
        self.assertEqual(Elder.objects.count(), 24)
        self.assertEqual(ServiceItem.objects.count(), 6)
        self.assertEqual(ServiceRule.objects.count(), 6)
        self.assertEqual(RequiredAction.objects.count(), 14)
        self.assertEqual(ServiceClip.objects.count(), 36)
        self.assertEqual(Clue.objects.count(), 16)
        self.assertTrue(User.objects.filter(username='admin').exists())

        for institution in Institution.objects.all():
            self.assertEqual(ServiceClip.objects.filter(institution=institution).count(), 6)
        for item in ServiceItem.objects.all():
            self.assertEqual(ServiceClip.objects.filter(service_item=item).count(), 6)
        for clip in ServiceClip.objects.select_related('caregiver', 'elder'):
            self.assertEqual(clip.caregiver.institution_id, clip.institution_id)
            self.assertEqual(clip.elder.institution_id, clip.institution_id)

    def test_seed_clip_payload_completeness(self):
        clips = list(ServiceClip.objects.order_by('id'))
        self.assertEqual([clip.id for clip in clips], [f'KP-{i:03d}' for i in range(1, 37)])
        dates = [clip.service_start.strftime('%Y-%m-%d') for clip in clips]
        self.assertGreaterEqual(sum(1 for value in dates if value == '2026-12-25'), 2)
        self.assertGreaterEqual(sum(1 for value in dates if value >= '2026-12-19'), 12)
        self.assertTrue(all('2026-11-26' <= value <= '2026-12-25' for value in dates))
        for clip in clips:
            self.assertEqual(len(clip.frames), int(clip.clip_duration * 5 + 1))
            self.assertAlmostEqual(clip.frames[0]['t'], 0)
            self.assertAlmostEqual(clip.frames[-1]['t'], clip.clip_duration, places=6)
            previous_end = 0.0
            for segment in clip.actions:
                self.assertGreaterEqual(segment['start'], 0)
                self.assertLessEqual(segment['end'], clip.clip_duration)
                self.assertGreater(segment['end'], segment['start'])
                self.assertGreaterEqual(segment['start'], previous_end - 1e-6)
                previous_end = segment['end']
        kinds = {
            element['kind']
            for clip in clips
            for element in clip.scene['elements']
        }
        for kind in ['bed', 'bathroomZone', 'toilet', 'sink', 'walker', 'chair', 'cabinet']:
            self.assertIn(kind, kinds)

    def test_clue_numbering_types_and_initial_dispositions(self):
        clues = list(Clue.objects.order_by('code'))
        self.assertEqual([clue.code for clue in clues], list(range(16)))
        self.assertEqual(
            {clue.type for clue in clues},
            {'no_service', 'short_duration', 'missing_action', 'suspected_posing'},
        )
        self.assertEqual({clue.severity for clue in clues}, {'medium', 'high'})
        states = {f'{clue.review_status}:{clue.rectify_status or "-"}' for clue in clues}
        self.assertEqual(
            states,
            {'dismissed:-', 'confirmed:closed', 'confirmed:in_progress', 'confirmed:pending', 'pending:-'},
        )
        for clue in clues:
            if clue.review_status == 'dismissed':
                self.assertIsNone(clue.rectify_status)
                self.assertEqual(compliance_from_findings([{'severity': clue.severity, 'review': 'dismissed'}]), 'compliant')
            if clue.review_status == 'confirmed':
                self.assertIsNotNone(clue.rectify_status)
            self.assertIsNotNone(clue.updated_at)

        # 初始处置按默认顺序 index % 8 分配
        fixture = {
            'clipId': clue.clip_id,
            'type': clue.type,
            'code': clue.code,
        }
        dispositions = build_initial_dispositions(
            [fixture],
            [{'id': clue.clip_id, 'serviceStart': clue.clip.service_start.strftime('%Y-%m-%d %H:%M')}],
        )
        self.assertEqual(dispositions[clue.code]['review'], 'dismissed')
        self.assertRegex(dispositions[clue.code]['updatedAt'], r'^2026-\d{2}-\d{2} \d{2}:\d{2}$')

    def test_matched_metrics_and_institution_rows(self):
        _period, snapshot, _clips, _models, findings = self._snapshot()
        metrics = snapshot['metrics']
        self.assertEqual(metrics['clipCount'], 36)
        self.assertEqual(metrics['compliantCount'], 22)
        self.assertEqual(metrics['suspectCount'], 5)
        self.assertEqual(metrics['violationCount'], 9)
        self.assertAlmostEqual(metrics['complianceRate'], 22 / 36, places=8)
        self.assertEqual(metrics['activeClueCount'], 14)
        self.assertEqual(
            metrics['clueCounts'],
            {'no_service': 3, 'short_duration': 5, 'missing_action': 3, 'suspected_posing': 3},
        )
        self.assertEqual(metrics['pendingReview'], 8)
        self.assertEqual(metrics['confirmedCount'], 6)
        self.assertEqual(metrics['rectification'], {'pending': 2, 'in_progress': 2, 'closed': 2})
        self.assertEqual(metrics['rectificationTotal'], 6)
        self.assertAlmostEqual(metrics['rectifyRate'], 2 / 6, places=8)

        rows = snapshot['rows']
        self.assertEqual(len(rows), 6)
        self.assertEqual(sum(row['clipCount'] for row in rows), metrics['clipCount'])
        self.assertEqual(sum(row['compliantCount'] for row in rows), metrics['compliantCount'])
        self.assertEqual(sum(row['activeClueCount'] for row in rows), metrics['activeClueCount'])
        self.assertEqual(sum(row['rectificationTotal'] for row in rows), metrics['rectificationTotal'])
        self.assertTrue(all(row['clipCount'] > 0 for row in rows))
        self.assertGreater(len({row['rectifyKey'] for row in rows}), 1)
        self.assertEqual(
            [row['institutionId'] for row in rows],
            ['inst-qinghe', 'inst-songlan', 'inst-anhe', 'inst-minghu', 'inst-qixia', 'inst-yunqi'],
        )
        distribution = snapshot['distribution']
        self.assertEqual(sum(item['count'] for item in distribution), metrics['activeClueCount'])
        self.assertEqual([item['type'] for item in distribution], CLUE_TYPE_ORDER)

    def test_trend_buckets_and_empty_period(self):
        period, snapshot, clips, _models, findings = self._snapshot()
        trend = snapshot['trend']
        self.assertEqual(len(trend), 7)
        self.assertEqual(sum(point['clipCount'] for point in trend), schema_sum := snapshot['metrics']['clipCount'])
        self.assertEqual(schema_sum, 36)
        for index, point in enumerate(trend):
            self.assertLessEqual(point['from'], point['to'])
            if index > 0:
                self.assertGreater(point['from'], trend[index - 1]['to'])
            if point['clipCount'] == 0:
                self.assertIsNone(point['complianceRate'])
        self.assertEqual(trend[0]['from'], period['from'])
        self.assertEqual(trend[-1]['to'], period['to'])
        self.assertEqual([point['label'] for point in trend][0], '11.26')
        self.assertEqual([point['clipCount'] for point in trend][-1], 12)

        empty_period = resolve_period({'preset': 'custom', 'from': '2020-01-01', 'to': '2020-01-02'})
        empty_clips = clips_between(clips, empty_period['from'], empty_period['to'])
        empty_metrics = compute_metrics(empty_clips, findings)
        self.assertEqual(empty_metrics['clipCount'], 0)
        self.assertIsNone(empty_metrics['complianceRate'])
        self.assertIsNone(empty_metrics['rectifyRate'])
        self.assertEqual(empty_metrics['activeClueCount'], 0)
        self.assertEqual(build_institution_rows(empty_clips, findings, api_views._institution_dicts()), [])
        empty_trend = build_trend(empty_clips, findings, empty_period['from'], empty_period['to'], 7)
        self.assertEqual(len(empty_trend), 2)
        self.assertTrue(all(point['complianceRate'] is None for point in empty_trend))
        empty_distribution = build_distribution(empty_metrics)
        self.assertTrue(all(item['ratio'] == 0 for item in empty_distribution))
        serialized = json.dumps({'rows': [], 'trend': empty_trend, 'metrics': empty_metrics})
        self.assertNotIn('NaN', serialized)
        self.assertNotIn('Infinity', serialized)

        empty_snapshot = {
            'period': empty_period,
            'metrics': empty_metrics,
            'rows': [],
            'distribution': empty_distribution,
        }
        report = create_report_snapshot(empty_snapshot, '2026-12-25 18:05')
        self.assertEqual(len(report['conclusions']), 1)
        self.assertIn('未检索到服务片段', report['conclusions'][0])

    def test_period_comparison_and_week_counts(self):
        _period, snapshot, clips, _models, findings = self._snapshot()
        week = resolve_period({'preset': 'week'})
        self.assertEqual(compute_metrics(clips_between(clips, week['from'], week['to']), findings)['clipCount'], 12)
        recent = resolve_period({'preset': '7d'})
        self.assertEqual(compute_metrics(clips_between(clips, recent['from'], recent['to']), findings)['clipCount'], 14)

        comparison = compare_period_metrics(clips, findings, '2026-12-19', '2026-12-25')
        self.assertEqual(comparison['previousFrom'], '2026-12-12')
        self.assertEqual(comparison['previousTo'], '2026-12-18')
        self.assertEqual(comparison['current']['clipCount'], 14)
        previous_period = resolve_period({'preset': 'custom', 'from': '2026-12-12', 'to': '2026-12-18'})
        _p, previous_snapshot, *_ = self._snapshot(previous_period)
        self.assertEqual(comparison['previous'], previous_snapshot['metrics'])
        self.assertGreater(comparison['previous']['clipCount'], 0)

    def test_recent_pending_clues_and_dismiss_impact(self):
        _period, snapshot, clips, models, findings = self._snapshot()
        recent = recent_pending_clues(findings, clips, 5)
        self.assertEqual(len(recent), 5)
        self.assertTrue(all(item['review'] == 'pending' for item in recent))
        clip_map = {clip['id']: clip for clip in clips}
        starts = [clip_map[item['clipId']]['serviceStart'] for item in recent]
        self.assertEqual(starts, sorted(starts, reverse=True))

        target = next(item for item in findings if item['review'] == 'pending')
        target_clip = clip_map[target['clipId']]
        before = compute_metrics([target_clip], findings)
        self.assertEqual(before['activeClueCount'], 1)
        after_findings = [
            {**item, 'review': 'dismissed', 'rectification': None} if item['id'] == target['id'] else item
            for item in findings
        ]
        after = compute_metrics([target_clip], after_findings)
        self.assertEqual(after['activeClueCount'], 0)
        self.assertEqual(after['compliantCount'], 1)
        self.assertEqual(after['complianceRate'], 1)
        self.assertEqual(
            after['clueCounts'],
            {'no_service': 0, 'short_duration': 0, 'missing_action': 0, 'suspected_posing': 0},
        )

    def test_report_snapshot(self):
        _period, snapshot, _clips, _models, _findings = self._snapshot()
        report = create_report_snapshot(snapshot, '2026-12-25 18:05')
        self.assertEqual(report['title'], '长期护理保险服务过程监管报表')
        self.assertEqual(report['metrics'], snapshot['metrics'])
        self.assertEqual(report['rows'], snapshot['rows'])
        self.assertEqual(report['period']['rangeLabel'], '2026-11-26 至 2026-12-25')
        self.assertGreaterEqual(len(report['conclusions']), 3)
        self.assertIn('36 条', report['conclusions'][0])
        self.assertEqual(report['generatedAt'], '2026-12-25 18:05')

    def test_csv_export_details(self):
        period, snapshot, clips, _models, findings = self._snapshot()
        period_clips = clips_between(clips, period['from'], period['to'])
        lookup = catalog_lookup()
        rows = build_detail_rows(period_clips, findings, lookup)
        self.assertEqual(len(rows), len(period_clips))
        self.assertEqual(len(CSV_HEADERS), 14)
        for row in rows:
            self.assertEqual(len(row), len(CSV_HEADERS))
            self.assertGreater(int(row[0]), 0)
            self.assertIsInstance(row[7], str)

        csv_text = build_detail_csv(period_clips, findings, lookup)
        self.assertTrue(csv_text.startswith('\ufeff'))
        self.assertIn('\r\n', csv_text)
        self.assertEqual(csv_text.split('\r\n')[0], '\ufeff' + ','.join(CSV_HEADERS))
        self.assertTrue(csv_text.endswith('\r\n'))

        self.assertEqual(escape_csv_cell('a,b'), '"a,b"')
        self.assertEqual(escape_csv_cell('a"b'), '"a""b"')
        self.assertEqual(escape_csv_cell('a\nb'), '"a\nb"')
        self.assertEqual(escape_csv_cell(12), '12')
        self.assertEqual(
            serialize_csv(['列一', '列二'], [['带,逗号', '带"引号']]),
            '\ufeff列一,列二\r\n"带,逗号","带""引号"\r\n',
        )

        no_service_row = next(row for row in rows if int(row[9]) > 0)
        self.assertEqual(no_service_row[7], '不合规')
        self.assertIn('待核查', no_service_row[13])
        self.assertTrue(any('已整改' in str(row[13]) for row in rows))
        self.assertEqual(
            build_detail_filename('2026-11-26', '2026-12-25'),
            '长护智眼_服务明细清单_2026-11-26_2026-12-25.csv',
        )

    def test_seed_command_guards_and_reset(self):
        self.assertEqual(User.objects.filter(username='admin').count(), 1)
        with self.assertRaises(CommandError):
            call_command('seed_demo', stdout=StringIO())

        target = Clue.objects.filter(review_status='pending').first()
        self.assertIsNotNone(target)
        target.review_status = 'dismissed'
        target.rectify_status = None
        target.save(update_fields=['review_status', 'rectify_status'])

        call_command('seed_demo', '--reset', stdout=StringIO())
        self.assertEqual(Clue.objects.count(), 16)
        self.assertIsNotNone(Clue.objects.filter(review_status='pending').first())
        self.assertTrue(User.objects.filter(username='admin').exists())
        self.assertEqual(Clue.objects.get(code=target.code).review_status, 'pending')
        self.assertTrue(User.objects.get(username='admin').check_password('CareSight@2026'))
