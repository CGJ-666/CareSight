import codecs
from io import StringIO
from urllib.parse import quote

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.regulation.models import Clue, ClueActionLog, ServiceClip

ADMIN_USERNAME = 'admin'
ADMIN_PASSWORD = 'CareSight@2026'


def _login(client, username=ADMIN_USERNAME, password=ADMIN_PASSWORD, remember=True, with_csrf=False):
    if with_csrf:
        client.get('/api/v1/auth/csrf/')
    payload = {'username': username, 'password': password, 'remember': remember}
    if with_csrf:
        token = client.cookies['csrftoken'].value
        return client.post('/api/v1/auth/login/', payload, format='json', HTTP_X_CSRFTOKEN=token)
    return client.post('/api/v1/auth/login/', payload, format='json')


class AuthTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        User.objects.create_user(
            username=ADMIN_USERNAME,
            password=ADMIN_PASSWORD,
            display_name='医保监管员',
            role='医保监管员',
        )

    def test_csrf_endpoint_sets_cookie(self):
        client = APIClient(enforce_csrf_checks=True)
        response = client.get('/api/v1/auth/csrf/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'ok': True})
        self.assertIn('csrftoken', client.cookies)

    def test_login_validation_and_wrong_credentials(self):
        client = APIClient()
        cases = [
            ({'username': '', 'password': 'x', 'remember': True}, 400, '请输入用户名 / 手机号'),
            ({'username': '   ', 'password': 'x', 'remember': True}, 400, '请输入用户名 / 手机号'),
            ({'username': 'admin', 'password': '', 'remember': True}, 400, '请输入密码'),
            ({'username': 'admin', 'password': 'wrong', 'remember': True}, 401, '账号或密码不正确'),
            ({'username': 'nobody', 'password': ADMIN_PASSWORD, 'remember': True}, 401, '账号或密码不正确'),
        ]
        for payload, expected_status, expected_message in cases:
            response = client.post('/api/v1/auth/login/', payload, format='json')
            self.assertEqual(response.status_code, expected_status, payload)
            self.assertEqual(response.json()['message'], expected_message)

    def test_login_me_logout_and_remember_expiry(self):
        client = APIClient()
        response = _login(client, remember=True)
        self.assertEqual(response.status_code, 200)
        session = response.json()['session']
        self.assertEqual(session['username'], 'admin')
        self.assertEqual(session['displayName'], '医保监管员')
        self.assertEqual(session['role'], '医保监管员')
        self.assertTrue(session['loginAt'])
        self.assertIn('sessionid', client.cookies)
        self.assertFalse(client.session.get_expire_at_browser_close())
        self.assertGreater(client.session.get_expiry_age(), 14 * 86400 - 300)

        me = client.get('/api/v1/auth/me/')
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()['session'], session)

        logout = client.post('/api/v1/auth/logout/', {}, format='json')
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(logout.json(), {'ok': True})
        self.assertEqual(client.get('/api/v1/auth/me/').status_code, 401)
        self.assertEqual(client.get('/api/v1/auth/me/').json()['message'], '未登录或登录已过期')

        session_only = APIClient()
        response = _login(session_only, remember=False)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(session_only.session.get_expire_at_browser_close())
        cookie = response.cookies.get('sessionid')
        self.assertIsNotNone(cookie)
        self.assertFalse(cookie.get('max-age'))

    def test_me_requires_authentication(self):
        client = APIClient()
        response = client.get('/api/v1/auth/me/')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {'message': '未登录或登录已过期'})

    def test_login_and_logout_require_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        client.get('/api/v1/auth/csrf/')
        no_token = client.post(
            '/api/v1/auth/login/',
            {'username': 'admin', 'password': ADMIN_PASSWORD, 'remember': True},
            format='json',
        )
        self.assertEqual(no_token.status_code, 403)
        self.assertIn('CSRF', no_token.json()['message'])

        response = _login(client, with_csrf=True)
        self.assertEqual(response.status_code, 200)

        no_token_logout = client.post('/api/v1/auth/logout/', {}, format='json')
        self.assertEqual(no_token_logout.status_code, 403)
        token = client.cookies['csrftoken'].value
        logout = client.post('/api/v1/auth/logout/', {}, format='json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(logout.status_code, 200)


class ApiEndpointTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_demo', '--reset', stdout=StringIO())

    def setUp(self):
        self.client = APIClient()
        response = _login(self.client)
        self.assertEqual(response.status_code, 200)

    def test_all_business_endpoints_require_login(self):
        anonymous = APIClient()
        endpoints = [
            '/api/v1/meta/',
            '/api/v1/overview/',
            '/api/v1/ledger/',
            '/api/v1/ledger/institutions/inst-qinghe/clips/',
            '/api/v1/ledger/export/',
            '/api/v1/reports/ledger/',
            '/api/v1/clips/',
            '/api/v1/clips/options/',
            '/api/v1/clips/KP-001/',
            '/api/v1/clues/',
        ]
        for endpoint in endpoints:
            response = anonymous.get(endpoint)
            self.assertEqual(response.status_code, 401, endpoint)
            self.assertEqual(response.json()['message'], '未登录或登录已过期')
        post = anonymous.post('/api/v1/clues/0/disposition/', {'action': 'confirm'}, format='json')
        self.assertEqual(post.status_code, 401)

    def test_meta(self):
        response = self.client.get('/api/v1/meta/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['dataCutoff'], '2026-12-25 18:00')
        self.assertEqual(data['today'], '2026-12-25')
        self.assertEqual(len(data['institutions']), 6)
        self.assertEqual(len(data['caregivers']), 18)
        self.assertEqual(len(data['serviceItems']), 6)
        self.assertEqual(data['defaultClipId'], 'KP-036')
        self.assertEqual(
            set(data['institutions'][0].keys()),
            {'id', 'name', 'shortName', 'district'},
        )
        self.assertEqual(data['institutions'][0]['id'], 'inst-qinghe')
        self.assertEqual(data['serviceItems'][0]['id'], 'feeding')
        self.assertEqual(
            set(data['caregivers'][0].keys()),
            {'id', 'name', 'institutionId', 'title'},
        )

    def test_overview_payload(self):
        response = self.client.get('/api/v1/overview/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['period']['rangeLabel'], '2026-11-26 至 2026-12-25')
        metrics = data['metrics']
        self.assertEqual(metrics['clipCount'], 36)
        self.assertEqual(metrics['compliantCount'], 22)
        self.assertEqual(metrics['suspectCount'], 5)
        self.assertEqual(metrics['violationCount'], 9)
        self.assertEqual(metrics['activeClueCount'], 14)
        self.assertEqual(metrics['pendingReview'], 8)
        self.assertEqual(metrics['confirmedCount'], 6)
        self.assertEqual(metrics['rectification'], {'pending': 2, 'in_progress': 2, 'closed': 2})
        self.assertEqual(data['institutionCount'], 6)
        self.assertEqual(data['serviceTypeCount'], 6)

        momentum = data['momentum']
        self.assertEqual(momentum['from'], '2026-12-19')
        self.assertEqual(momentum['to'], '2026-12-25')
        self.assertEqual(momentum['previousFrom'], '2026-12-12')
        self.assertEqual(momentum['previousTo'], '2026-12-18')
        self.assertEqual(momentum['current']['clipCount'], 14)

        self.assertEqual(len(data['trend']), 7)
        self.assertEqual(sum(item['clipCount'] for item in data['trend']), 36)
        self.assertEqual(len(data['distribution']), 4)
        self.assertEqual(sum(item['count'] for item in data['distribution']), 14)
        self.assertEqual(
            [row['institutionId'] for row in data['ranking']],
            [
                'inst-minghu',
                'inst-qixia',
                'inst-yunqi',
                'inst-anhe',
                'inst-qinghe',
                'inst-songlan',
            ],
        )
        recent = data['recentPendingClues']
        self.assertEqual(len(recent), 5)
        for item in recent:
            self.assertEqual(item['review'], 'pending')
            self.assertIn('clip', item)
            for key in ['serviceStart', 'institutionName', 'elderName', 'serviceName']:
                self.assertIn(key, item['clip'])
            self.assertIn('availableActions', item)

    def test_ledger_payload_periods_and_pagination(self):
        response = self.client.get('/api/v1/ledger/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['period']['preset'], '30d')
        self.assertEqual(data['metrics']['clipCount'], 36)
        self.assertEqual(data['comparison']['previousFrom'], '2026-10-27')
        self.assertEqual(data['comparison']['previousTo'], '2026-11-25')
        rows = data['rows']
        self.assertEqual(rows['count'], 6)
        self.assertEqual(rows['page'], 1)
        self.assertEqual(rows['page_size'], 10)
        self.assertEqual(rows['total_pages'], 1)
        self.assertEqual(len(rows['results']), 6)
        self.assertEqual(rows['results'][0]['institutionId'], 'inst-qinghe')
        for key in ['institutionName', 'rectifyKey', 'rectifyLabel', 'complianceRate']:
            self.assertIn(key, rows['results'][0])

        week = self.client.get('/api/v1/ledger/?period=week').json()
        self.assertEqual(week['metrics']['clipCount'], 12)
        self.assertEqual(week['period']['rangeLabel'], '2026-12-21 至 2026-12-25')

        recent = self.client.get('/api/v1/ledger/?period=7d').json()
        self.assertEqual(recent['metrics']['clipCount'], 14)

        size20 = self.client.get('/api/v1/ledger/?page_size=20').json()
        self.assertEqual(size20['rows']['page_size'], 20)
        fallback = self.client.get('/api/v1/ledger/?page_size=15').json()
        self.assertEqual(fallback['rows']['page_size'], 10)
        clamped = self.client.get('/api/v1/ledger/?page=5').json()
        self.assertEqual(clamped['rows']['page'], 1)
        self.assertEqual(len(clamped['rows']['results']), 6)

    def test_institution_clips_drawer_endpoint(self):
        response = self.client.get('/api/v1/ledger/institutions/inst-qinghe/clips/?period=30d')
        self.assertEqual(response.status_code, 200)
        results = response.json()['results']
        self.assertEqual(len(results), 6)
        starts = [item['serviceStart'] for item in results]
        self.assertEqual(starts, sorted(starts, reverse=True))
        for item in results:
            self.assertEqual(item['institutionId'], 'inst-qinghe')
            self.assertIn(item['effectiveStatus'], {'compliant', 'suspect', 'violation'})
            self.assertIn('activeClues', item)
            self.assertEqual(item['activeClueCount'], len(item['activeClues']))
            self.assertIsInstance(item['hasAnyClue'], bool)
            self.assertIn('serviceName', item)
            self.assertIn('elderName', item)
            self.assertIn('caregiverName', item)

        missing = self.client.get('/api/v1/ledger/institutions/inst-none/clips/')
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()['message'], '机构不存在')

    def test_report_and_csv_export(self):
        report_response = self.client.get('/api/v1/reports/ledger/?period=30d')
        self.assertEqual(report_response.status_code, 200)
        report = report_response.json()
        self.assertEqual(report['title'], '长期护理保险服务过程监管报表')
        self.assertEqual(report['period']['rangeLabel'], '2026-11-26 至 2026-12-25')
        self.assertRegex(report['generatedAt'], r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$')
        self.assertEqual(len(report['rows']), 6)
        self.assertEqual(report['metrics']['clipCount'], 36)
        self.assertGreaterEqual(len(report['conclusions']), 3)
        self.assertIn('36 条', report['conclusions'][0])

        export_response = self.client.get('/api/v1/ledger/export/?period=30d')
        self.assertEqual(export_response.status_code, 200)
        self.assertTrue(export_response['Content-Type'].startswith('text/csv'))
        self.assertIn('charset=utf-8', export_response['Content-Type'])
        filename = '长护智眼_服务明细清单_2026-11-26_2026-12-25.csv'
        self.assertIn(f"filename*=UTF-8''{quote(filename)}", export_response['Content-Disposition'])
        self.assertTrue(export_response.content.startswith(codecs.BOM_UTF8))
        text = export_response.content.decode('utf-8-sig')
        lines = text.split('\r\n')
        self.assertEqual(
            lines[0],
            '序号,机构,护理员,老人,服务项目,服务开始时间,实际服务时长(分钟),'
            '当前达标状态,未排除疑点数,未服务,服务时长不足,动作缺失,疑似摆拍,核查/整改汇总',
        )
        self.assertEqual(len([line for line in lines if line]), 37)
        self.assertTrue(text.endswith('\r\n'))

        empty_export = self.client.get('/api/v1/ledger/export/?period=custom&from=2020-01-01&to=2020-01-02')
        self.assertEqual(empty_export.status_code, 200)
        empty_lines = [line for line in empty_export.content.decode('utf-8-sig').split('\r\n') if line]
        self.assertEqual(len(empty_lines), 1)

    def test_clip_search_filters_and_validation(self):
        all_response = self.client.get('/api/v1/clips/')
        self.assertEqual(all_response.status_code, 200)
        data = all_response.json()
        self.assertEqual(data['count'], 36)
        self.assertEqual(data['page'], 1)
        self.assertEqual(data['page_size'], 10)
        self.assertEqual(data['total_pages'], 4)
        self.assertEqual(len(data['results']), 10)
        starts = [item['serviceStart'] for item in data['results']]
        self.assertEqual(starts, sorted(starts, reverse=True))
        first = data['results'][0]
        for key in [
            'institutionId', 'institutionName', 'institutionShortName', 'district',
            'caregiverId', 'caregiverName', 'elderId', 'elderName', 'elderCareLevel',
            'serviceId', 'serviceName', 'serviceShortName', 'sceneType', 'serviceStart',
            'actualMinutes', 'clipDuration', 'effectiveStatus', 'activeClueCount',
            'activeClues', 'hasAnyClue',
        ]:
            self.assertIn(key, first)

        clip = ServiceClip.objects.select_related('caregiver', 'elder').get(id='KP-001')
        date = clip.service_start.strftime('%Y-%m-%d')
        params = {
            'inst': clip.institution_id,
            'cg': clip.caregiver_id,
            'elder': clip.elder.name,
            'from': date,
            'to': date,
            'svc': clip.service_item_id,
            'status': 'compliant',
        }
        exact = self.client.get('/api/v1/clips/', params).json()
        self.assertEqual(exact['count'], 1)
        self.assertEqual(exact['results'][0]['id'], 'KP-001')
        self.assertEqual(self.client.get('/api/v1/clips/', {**params, 'status': 'violation'}).json()['count'], 0)
        self.assertEqual(self.client.get('/api/v1/clips/', {**params, 'elder': '不存在'}).json()['count'], 0)

        mismatched = self.client.get('/api/v1/clips/', {'inst': 'inst-qinghe', 'cg': 'cg-021'}).json()
        self.assertEqual(mismatched['count'], 6)
        self.assertTrue(all(item['institutionId'] == 'inst-qinghe' for item in mismatched['results']))

        invalid_ignored = self.client.get(
            '/api/v1/clips/',
            {'inst': 'bad', 'cg': 'bad', 'svc': 'bad', 'status': 'bad', 'from': '2026-13-40'},
        ).json()
        self.assertEqual(invalid_ignored['count'], 36)

        bad_range = self.client.get('/api/v1/clips/', {'from': '2026-12-25', 'to': '2026-12-01'})
        self.assertEqual(bad_range.status_code, 400)
        self.assertEqual(bad_range.json()['message'], '开始日期不能晚于结束日期')

        page2 = self.client.get('/api/v1/clips/?page_size=20&page=2').json()
        self.assertEqual(page2['page_size'], 20)
        self.assertEqual(page2['total_pages'], 2)
        self.assertEqual(len(page2['results']), 16)

        fallback = self.client.get('/api/v1/clips/?page_size=15').json()
        self.assertEqual(fallback['page_size'], 10)
        self.assertEqual(len(fallback['results']), 10)

        last = self.client.get('/api/v1/clips/?page=99').json()
        self.assertEqual(last['page'], 4)
        self.assertEqual(len(last['results']), 6)

    def test_clip_options_and_detail(self):
        options = self.client.get('/api/v1/clips/options/').json()
        self.assertEqual(options['defaultClipId'], 'KP-036')
        self.assertEqual(len(options['results']), 36)
        item = options['results'][0]
        for key in ['id', 'serviceStart', 'elderName', 'serviceShortName', 'institutionShortName']:
            self.assertIn(key, item)

        clue = Clue.objects.filter(review_status='pending').order_by('code').first()
        detail_resp = self.client.get(f'/api/v1/clips/{clue.clip_id}/')
        self.assertEqual(detail_resp.status_code, 200)
        detail = detail_resp.json()
        clip = detail['clip']
        for key in [
            'id', 'institutionId', 'caregiverId', 'elderId', 'serviceId', 'sceneType',
            'serviceStart', 'actualMinutes', 'clipDuration', 'frames', 'actions', 'scene',
        ]:
            self.assertIn(key, clip)
        self.assertIsInstance(clip['frames'], list)
        self.assertGreater(len(clip['frames']), 0)
        context = detail['context']
        for key in [
            'institutionName', 'institutionShortName', 'caregiverName', 'elderName',
            'elderCareLevel', 'serviceName', 'serviceShortName', 'elderGender', 'elderAge',
            'caregiverTitle',
        ]:
            self.assertIn(key, context)
        rule = detail['rule']
        self.assertGreater(len(rule['requiredActions']), 0)
        self.assertIn('clause', rule)
        evaluation = detail['evaluation']
        for key in [
            'clipId', 'effectiveSeconds', 'effectiveRatio', 'maxIdleGap', 'actionSeconds',
            'missingActions', 'durationMet', 'ratioMet', 'idleMet',
        ]:
            self.assertIn(key, evaluation)
        self.assertEqual(evaluation['clipId'], clue.clip_id)
        findings = detail['findings']
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]['id'], str(clue.code))
        self.assertEqual(findings[0]['review'], clue.review_status)
        self.assertEqual(findings[0]['availableActions'], ['confirm', 'dismiss'])

        missing = self.client.get('/api/v1/clips/KP-999/')
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()['message'], '服务片段不存在')

    def test_clues_list_filters_and_counts(self):
        response = self.client.get('/api/v1/clues/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(
            data['counts'],
            {'no_service': 3, 'short_duration': 5, 'missing_action': 3, 'suspected_posing': 3},
        )
        self.assertEqual(data['count'], 16)
        self.assertEqual(data['page'], 1)
        self.assertEqual(data['page_size'], 10)
        self.assertEqual(data['total_pages'], 2)
        self.assertEqual(len(data['results']), 10)
        self.assertTrue(all(item['id'].isdigit() for item in data['results']))
        self.assertIn('clip', data['results'][0])

        page2 = self.client.get('/api/v1/clues/?page=2').json()
        self.assertEqual(len(page2['results']), 6)
        size20 = self.client.get('/api/v1/clues/?page_size=20').json()
        self.assertEqual(len(size20['results']), 16)
        self.assertEqual(self.client.get('/api/v1/clues/?page_size=15').json()['page_size'], 10)

        by_type = self.client.get('/api/v1/clues/?type=no_service').json()
        self.assertEqual(by_type['count'], 3)
        self.assertEqual(by_type['counts']['no_service'], 3)
        self.assertEqual(by_type['counts']['short_duration'], 5)
        self.assertTrue(all(item['type'] == 'no_service' for item in by_type['results']))

        self.assertEqual(self.client.get('/api/v1/clues/?review=pending').json()['count'], 8)
        self.assertEqual(self.client.get('/api/v1/clues/?review=dismissed').json()['count'], 2)
        self.assertEqual(self.client.get('/api/v1/clues/?rectify=closed').json()['count'], 2)
        self.assertEqual(self.client.get('/api/v1/clues/?rectify=pending').json()['count'], 2)
        self.assertEqual(self.client.get('/api/v1/clues/?rectify=in_progress').json()['count'], 2)
        self.assertEqual(self.client.get('/api/v1/clues/?rectify=none').json()['count'], 10)

        by_inst = self.client.get('/api/v1/clues/?institution=inst-qinghe').json()
        self.assertGreater(by_inst['count'], 0)
        self.assertTrue(all(item['clip']['institutionId'] == 'inst-qinghe' for item in by_inst['results']))

        first_clue = Clue.objects.order_by('code').first()
        by_clip = self.client.get(f'/api/v1/clues/?clip={first_clue.clip_id}').json()
        self.assertEqual(by_clip['count'], 1)
        self.assertEqual(by_clip['results'][0]['clipId'], first_clue.clip_id)
        self.assertEqual(by_clip['results'][0]['id'], str(first_clue.code))

        by_keyword = self.client.get('/api/v1/clues/', {'keyword': str(first_clue.code)}).json()
        self.assertEqual(by_keyword['count'], 1)
        self.assertEqual(by_keyword['results'][0]['id'], str(first_clue.code))
        elder_name = first_clue.clip.elder.name
        by_elder = self.client.get('/api/v1/clues/', {'keyword': elder_name}).json()
        self.assertGreater(by_elder['count'], 0)
        self.assertTrue(any(item['id'] == str(first_clue.code) for item in by_elder['results']))
        self.assertEqual(self.client.get('/api/v1/clues/', {'keyword': '不存在的人'}).json()['count'], 0)

        service_date = first_clue.clip.service_start.strftime('%Y-%m-%d')
        by_date = self.client.get('/api/v1/clues/', {'from': service_date, 'to': service_date}).json()
        self.assertGreater(by_date['count'], 0)
        self.assertTrue(all(item['clip']['serviceStart'].startswith(service_date) for item in by_date['results']))
        self.assertEqual(self.client.get('/api/v1/clues/', {'from': '2020-01-01', 'to': '2020-01-02'}).json()['count'], 0)

        bad_range = self.client.get('/api/v1/clues/', {'from': '2026-12-25', 'to': '2026-12-01'})
        self.assertEqual(bad_range.status_code, 400)
        self.assertEqual(bad_range.json()['message'], '开始日期不能晚于结束日期')

        all_items = size20['results']
        starts = [item['clip']['serviceStart'] for item in all_items]
        self.assertEqual(starts, sorted(starts, reverse=True))

    def test_disposition_state_machine_and_stats_sync(self):
        before = self.client.get('/api/v1/overview/').json()['metrics']
        self.assertEqual(before['activeClueCount'], 14)
        self.assertEqual(before['pendingReview'], 8)
        self.assertEqual(before['confirmedCount'], 6)

        pending = Clue.objects.order_by('code').filter(review_status='pending').first()
        self.assertIsNotNone(pending)
        url = f'/api/v1/clues/{pending.code}/disposition/'

        confirm = self.client.post(url, {'action': 'confirm'}, format='json')
        self.assertEqual(confirm.status_code, 200)
        confirmed = confirm.json()
        self.assertEqual(confirmed['review'], 'confirmed')
        self.assertEqual(confirmed['rectification'], 'pending')
        self.assertEqual(confirmed['availableActions'], ['start_rectify'])
        self.assertRegex(confirmed['updatedAt'], r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$')
        self.assertIn('clip', confirmed)

        clue = Clue.objects.get(code=pending.code)
        self.assertEqual(clue.review_status, 'confirmed')
        self.assertEqual(clue.rectify_status, 'pending')
        self.assertEqual(clue.updated_by.username, 'admin')
        log = ClueActionLog.objects.filter(clue=clue).order_by('id').first()
        self.assertEqual(log.action, 'confirm')
        self.assertEqual(log.from_review, 'pending')
        self.assertIsNone(log.from_rectify)
        self.assertEqual(log.to_review, 'confirmed')
        self.assertEqual(log.to_rectify, 'pending')
        self.assertEqual(log.actor.username, 'admin')

        after_confirm = self.client.get('/api/v1/overview/').json()['metrics']
        self.assertEqual(after_confirm['compliantCount'], before['compliantCount'])
        self.assertEqual(after_confirm['suspectCount'], before['suspectCount'])
        self.assertEqual(after_confirm['violationCount'], before['violationCount'])
        self.assertEqual(after_confirm['activeClueCount'], before['activeClueCount'])
        self.assertEqual(after_confirm['pendingReview'], before['pendingReview'] - 1)
        self.assertEqual(after_confirm['confirmedCount'], before['confirmedCount'] + 1)
        self.assertEqual(after_confirm['rectification']['pending'], before['rectification']['pending'] + 1)

        start = self.client.post(url, {'action': 'start_rectify'}, format='json')
        self.assertEqual(start.status_code, 200)
        self.assertEqual(start.json()['rectification'], 'in_progress')
        self.assertEqual(start.json()['availableActions'], ['close_rectify'])

        close = self.client.post(url, {'action': 'close_rectify'}, format='json')
        self.assertEqual(close.status_code, 200)
        self.assertEqual(close.json()['rectification'], 'closed')
        self.assertEqual(close.json()['availableActions'], [])
        self.assertEqual(ClueActionLog.objects.filter(clue=clue).count(), 3)

        conflict = self.client.post(url, {'action': 'confirm'}, format='json')
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(conflict.json()['message'], '当前状态不允许该操作')
        self.assertEqual(self.client.post(url, {'action': 'dismiss'}, format='json').status_code, 409)

        another = (
            Clue.objects.order_by('code')
            .filter(review_status='pending')
            .exclude(code=pending.code)
            .first()
        )
        dismiss = self.client.post(f'/api/v1/clues/{another.code}/disposition/', {'action': 'dismiss'}, format='json')
        self.assertEqual(dismiss.status_code, 200)
        dismissed = dismiss.json()
        self.assertEqual(dismissed['review'], 'dismissed')
        self.assertIsNone(dismissed['rectification'])
        self.assertEqual(dismissed['availableActions'], [])
        self.assertIsNone(Clue.objects.get(code=another.code).rectify_status)

        after_dismiss = self.client.get('/api/v1/overview/').json()['metrics']
        self.assertEqual(after_dismiss['activeClueCount'], before['activeClueCount'] - 1)
        self.assertEqual(
            after_dismiss['compliantCount'] + after_dismiss['suspectCount'] + after_dismiss['violationCount'],
            36,
        )
        self.assertEqual(
            after_dismiss['compliantCount'] + after_dismiss['suspectCount'] + after_dismiss['violationCount'],
            before['compliantCount'] + before['suspectCount'] + before['violationCount'],
        )
        self.assertGreater(after_dismiss['compliantCount'], before['compliantCount'])

        # 排除后不改变已确认线索
        confirmed_again = self.client.get('/api/v1/clues/', {'keyword': str(pending.code)}).json()
        self.assertEqual(confirmed_again['results'][0]['review'], 'confirmed')
        self.assertEqual(confirmed_again['results'][0]['rectification'], 'closed')

    def test_disposition_errors_and_csrf(self):
        pending = Clue.objects.filter(review_status='pending').order_by('code').first()
        url = f'/api/v1/clues/{pending.code}/disposition/'
        self.assertEqual(self.client.post(url, {'action': 'bogus'}, format='json').status_code, 400)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 400)
        missing = self.client.post('/api/v1/clues/9999/disposition/', {'action': 'confirm'}, format='json')
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()['message'], '线索不存在')
        non_numeric = self.client.post('/api/v1/clues/abc/disposition/', {'action': 'confirm'}, format='json')
        self.assertEqual(non_numeric.status_code, 404)

        enforce = APIClient(enforce_csrf_checks=True)
        self.assertEqual(_login(enforce, with_csrf=True).status_code, 200)
        no_token = enforce.post(url, {'action': 'confirm'}, format='json')
        self.assertEqual(no_token.status_code, 403)
        self.assertIn('CSRF', no_token.json()['message'])
        token = enforce.cookies['csrftoken'].value
        with_token = enforce.post(url, {'action': 'confirm'}, format='json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(with_token.status_code, 200)
        self.assertEqual(with_token.json()['review'], 'confirmed')
