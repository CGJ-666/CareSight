from copy import deepcopy

from django.test import SimpleTestCase

from apps.regulation.services.compliance import (
    available_disposition_actions,
    compliance_from_findings,
    detect_clip_findings,
    detect_findings,
    evaluate_clip,
    find_largest_gap,
    fmt,
    js_round_1,
    transition_disposition,
)
from apps.regulation.services.seed import load_fixture


class ComplianceEngineTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        fixture = load_fixture()
        cls.clips = fixture['clips']
        cls.rules = fixture['catalog']['rules']
        cls.rule_map = {rule['serviceId']: rule for rule in cls.rules}
        cls.feeding_rule = cls.rule_map['feeding']

    def fixture_clip(self, actions, partial=None):
        clip = {
            'id': 'T-001',
            'institutionId': 'inst-qinghe',
            'caregiverId': 'cg-011',
            'elderId': 'el-011',
            'serviceId': 'feeding',
            'sceneType': 'bedside',
            'serviceStart': '2026-12-20 09:00',
            'actualMinutes': 15,
            'clipDuration': 20,
            'frames': [],
            'actions': actions,
            'scene': {'width': 1000, 'height': 620, 'elements': []},
        }
        if partial:
            clip.update(partial)
        return clip

    def findings_of(self, actions, partial=None):
        clip = self.fixture_clip(actions, partial)
        return {
            'clip': clip,
            'findings': detect_clip_findings(clip, self.feeding_rule),
            'evaluation': evaluate_clip(clip, self.feeding_rule),
        }

    def test_no_service_generates_single_high_risk_clue(self):
        result = self.findings_of([], {'actualMinutes': 0})
        findings = result['findings']
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]['type'], 'no_service')
        self.assertEqual(findings[0]['severity'], 'high')
        self.assertEqual(findings[0]['evidenceStart'], 0)
        self.assertEqual(findings[0]['evidenceEnd'], 20)
        self.assertEqual(findings[0]['focusSec'], 0)

    def test_actions_below_1_5_seconds_treated_as_no_service(self):
        result = self.findings_of(
            [
                {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 0.6},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 1, 'end': 1.4},
            ]
        )
        self.assertEqual([item['type'] for item in result['findings']], ['no_service'])

    def test_short_duration_severity_thresholds(self):
        actions = [
            {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 2},
            {'action': 'feeding_assist', 'label': '辅助进食', 'start': 2, 'end': 20},
        ]
        result = self.findings_of(actions, {'actualMinutes': 10})
        self.assertEqual(
            [(item['type'], item['severity']) for item in result['findings']],
            [('short_duration', 'medium')],
        )
        self.assertEqual(self.findings_of(actions, {'actualMinutes': 8.4})['findings'][0]['severity'], 'medium')
        self.assertEqual(self.findings_of(actions, {'actualMinutes': 8.39})['findings'][0]['severity'], 'high')
        self.assertEqual(self.findings_of(actions, {'actualMinutes': 12})['findings'], [])

    def test_missing_core_and_non_core_action_severity(self):
        core_missing = self.findings_of(
            [{'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 18}]
        )
        self.assertEqual(len(core_missing['findings']), 1)
        self.assertEqual(core_missing['findings'][0]['type'], 'missing_action')
        self.assertEqual(core_missing['findings'][0]['severity'], 'high')
        self.assertEqual(
            core_missing['findings'][0]['title'],
            '核心动作「辅助进食」缺失',
        )

        non_core_missing = self.findings_of(
            [{'action': 'feeding_assist', 'label': '辅助进食', 'start': 0, 'end': 18}]
        )
        self.assertEqual(len(non_core_missing['findings']), 1)
        self.assertEqual(non_core_missing['findings'][0]['type'], 'missing_action')
        self.assertEqual(non_core_missing['findings'][0]['severity'], 'medium')

    def test_exact_ratio_and_idle_thresholds_do_not_trigger_posing(self):
        result = self.findings_of(
            [
                {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 3},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 11, 'end': 14},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 17, 'end': 20},
            ]
        )
        evaluation = result['evaluation']
        self.assertAlmostEqual(evaluation['effectiveSeconds'], 9, places=6)
        self.assertAlmostEqual(evaluation['effectiveRatio'], 0.45, places=6)
        self.assertAlmostEqual(evaluation['maxIdleGap']['length'], 8, places=6)
        self.assertEqual(result['findings'], [])

    def test_idle_gap_over_limit_medium_posing_uses_longest_gap(self):
        result = self.findings_of(
            [
                {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 2},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 2, 'end': 6},
            ]
        )
        evaluation = result['evaluation']
        self.assertEqual(evaluation['maxIdleGap'], {'start': 6.0, 'end': 20.0, 'length': 14.0})
        self.assertEqual(len(result['findings']), 1)
        finding = result['findings'][0]
        self.assertEqual(finding['type'], 'suspected_posing')
        self.assertEqual(finding['severity'], 'medium')
        self.assertEqual(finding['evidenceStart'], 6)
        self.assertEqual(finding['evidenceEnd'], 20)
        self.assertEqual(finding['focusSec'], 6)

    def test_ratio_below_half_becomes_high_risk_posing(self):
        result = self.findings_of(
            [
                {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 2},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 2, 'end': 4},
            ]
        )
        self.assertEqual(len(result['findings']), 1)
        self.assertEqual(result['findings'][0]['type'], 'suspected_posing')
        self.assertEqual(result['findings'][0]['severity'], 'high')

    def test_ratio_low_without_long_gap_uses_full_clip_evidence(self):
        result = self.findings_of(
            [
                {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 2},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 8, 'end': 10},
                {'action': 'feeding_assist', 'label': '辅助进食', 'start': 16, 'end': 18},
            ]
        )
        self.assertAlmostEqual(result['evaluation']['effectiveRatio'], 0.3, places=6)
        self.assertAlmostEqual(result['evaluation']['maxIdleGap']['length'], 6, places=6)
        self.assertEqual(len(result['findings']), 1)
        finding = result['findings'][0]
        self.assertEqual(finding['type'], 'suspected_posing')
        self.assertEqual(finding['severity'], 'medium')
        self.assertEqual(finding['evidenceStart'], 0)
        self.assertEqual(finding['evidenceEnd'], 20)
        self.assertEqual(finding['focusSec'], 0)

    def test_short_duration_and_missing_action_both_generated(self):
        result = self.findings_of(
            [{'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 18}],
            {'actualMinutes': 6},
        )
        self.assertEqual(
            sorted(item['type'] for item in result['findings']),
            ['missing_action', 'short_duration'],
        )
        self.assertTrue(all(item['severity'] == 'high' for item in result['findings']))

    def test_overlapping_actions_not_double_counted(self):
        evaluation = evaluate_clip(
            self.fixture_clip(
                [
                    {'action': 'sit_prepare', 'label': '坐位准备', 'start': 0, 'end': 5},
                    {'action': 'feeding_assist', 'label': '辅助进食', 'start': 3, 'end': 9},
                    {'action': 'feeding_assist', 'label': '辅助进食', 'start': 17, 'end': 25},
                ]
            ),
            self.feeding_rule,
        )
        self.assertAlmostEqual(evaluation['effectiveSeconds'], 12, places=6)
        self.assertAlmostEqual(evaluation['actionSeconds']['feeding_assist'], 9, places=6)
        self.assertEqual(evaluation['maxIdleGap'], {'start': 9.0, 'end': 17.0, 'length': 8.0})
        self.assertEqual(find_largest_gap([{'start': 0, 'end': 20}], 20)['length'], 0)

    def test_js_compatible_rounding_and_formatting(self):
        self.assertEqual(js_round_1(0.05), 0.1)
        self.assertEqual(js_round_1(1.25), 1.3)
        self.assertEqual(fmt(16.0), '16')
        self.assertEqual(fmt(8.4), '8.4')
        self.assertEqual(fmt(0.0), '0')

    def test_disposition_state_machine(self):
        confirmed = transition_disposition('pending', None, 'confirm', '2026-12-25 10:00')
        self.assertEqual(confirmed, {'review': 'confirmed', 'rectification': 'pending', 'updatedAt': '2026-12-25 10:00'})
        self.assertEqual(available_disposition_actions('pending', None), ['confirm', 'dismiss'])
        started = transition_disposition('confirmed', 'pending', 'start_rectify', '2026-12-25 10:05')
        self.assertEqual(started['rectification'], 'in_progress')
        self.assertEqual(available_disposition_actions('confirmed', 'in_progress'), ['close_rectify'])
        closed = transition_disposition('confirmed', 'in_progress', 'close_rectify', '2026-12-25 10:10')
        self.assertEqual(closed['rectification'], 'closed')
        self.assertEqual(available_disposition_actions('confirmed', 'closed'), [])

        self.assertIsNone(transition_disposition('pending', None, 'start_rectify', 'now'))
        self.assertIsNone(transition_disposition('pending', None, 'close_rectify', 'now'))
        self.assertIsNone(transition_disposition('confirmed', 'pending', 'confirm', 'now'))
        self.assertIsNone(transition_disposition('confirmed', 'pending', 'close_rectify', 'now'))
        self.assertIsNone(transition_disposition('confirmed', 'in_progress', 'start_rectify', 'now'))
        self.assertIsNone(transition_disposition('confirmed', 'closed', 'start_rectify', 'now'))
        self.assertIsNone(transition_disposition('dismissed', None, 'confirm', 'now'))

    def test_dismissed_clues_restore_compliance(self):
        clip = self.fixture_clip([], {'actualMinutes': 0})
        findings = detect_clip_findings(clip, self.feeding_rule)
        effective = [{**findings[0], 'review': 'pending'}]
        self.assertEqual(compliance_from_findings(effective), 'violation')
        dismissed = [{**findings[0], 'review': 'dismissed', 'rectification': None}]
        self.assertEqual(compliance_from_findings(dismissed), 'compliant')
        medium = [{**findings[0], 'severity': 'medium', 'review': 'pending'}]
        self.assertEqual(compliance_from_findings(medium), 'suspect')
        self.assertEqual(compliance_from_findings([]), 'compliant')

    def test_seed_findings_numbering_and_distribution(self):
        findings = detect_findings(self.clips, self.rules)
        self.assertEqual(len(findings), 16)
        self.assertEqual([item['code'] for item in findings], list(range(16)))
        self.assertEqual(
            {item['type'] for item in findings},
            {'no_service', 'short_duration', 'missing_action', 'suspected_posing'},
        )
        self.assertEqual({item['severity'] for item in findings}, {'medium', 'high'})
        # 同一片段最多一条线索（由造数配方决定）
        self.assertEqual(len({item['clipId'] for item in findings}), len(findings))

        # 每个片段编号互不重复、按服务时间倒序排列
        clips_by_id = {clip['id']: clip for clip in self.clips}
        starts = [clips_by_id[item['clipId']]['serviceStart'] for item in findings]
        self.assertEqual(starts, sorted(starts, reverse=True))

    def test_fixture_clip_shapes_preserved(self):
        self.assertEqual(len(self.clips), 36)
        self.assertEqual(
            [clip['id'] for clip in self.clips],
            [f'KP-{index:03d}' for index in range(1, 37)],
        )
        sample = deepcopy(self.clips[0])
        self.assertGreater(len(sample['frames']), 0)
        self.assertIsInstance(sample['actions'], list)
        self.assertIsInstance(sample['scene']['elements'], list)
