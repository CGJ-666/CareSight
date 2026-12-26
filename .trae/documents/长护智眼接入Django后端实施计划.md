# 长护智眼接入 Django + MySQL 后端实施计划

## 1. 目标与范围

将当前纯前端演示平台“长护智眼”整体切换为 **React 前端 + Django REST Framework 后端 + MySQL 8（数据库 `CareSight`）** 的前后端分离架构，后端成为业务数据、规则判定、统计口径、线索状态与认证会话的唯一事实来源。

首期范围（已与用户确认）：

- **后端完整接管**：规则评估、疑点生成与编号、合规判定、总览/台账统计、检索筛选与分页、报表、CSV、线索处置状态机全部由 Django 完成；前端只负责请求、渲染与交互。
- **真实登录认证**：使用 Django 内置用户体系 + Session Cookie + CSRF；移除“任意非空账号密码可登录”的演示逻辑；保留“记住登录状态”、退出登录、深链回跳。
- **全量替换现有功能**：登录、监管总览、服务回放、服务检索、疑点线索、监管台账、监管报表与明细 CSV 全部改为调用后端 API。
- **数据来源**：用一次性导出脚本把现有前端目录、规则、36 个服务片段（含骨架帧、动作片段、场景）导出为 JSON 夹具；由 Django 管理命令导入 MySQL，并用 Python 规则引擎重新生成线索与初始核查/整改状态。
- **首期不做**：Django Admin、片段上传/采集接口、多角色权限、机构端登录、旧浏览器 `localStorage` 处置记录迁移。

## 2. 现状分析

### 2.1 前端数据与业务逻辑（全部在浏览器内）

- `src/domain/catalog.ts`：硬编码 6 家机构、18 名护理员、24 位老人、6 个服务项目及各类中文标签/枚举。
- `src/domain/types.ts`：核心类型 `ServiceClip`、`Finding`、`Disposition`、`EffectiveFinding`、`ClipEvaluation`、`ServiceRule` 等；同时定义 `DEMO_NOW='2026-12-25 18:00'`、`FPS=5`、`STORAGE_KEY`。
- `src/domain/seed.ts` + `src/domain/skeleton/{compile,poses}.ts`：确定性生成 36 个 `KP-001`–`KP-036` 片段（骨架帧、动作、场景）与 `buildInitialDispositions` 初始处置状态。
- `src/domain/compliance/engine.ts` + `rules.ts`：`evaluateClip`、`detectClipFindings`、`detectFindings`（按服务时间倒序/focusSec/类型顺序从 0 分配线索编号）、`applyDispositions`、`complianceFromFindings`、`transitionDisposition`、`availableDispositionActions`。
- `src/domain/ledger.ts`：`computeMetrics`、`buildLedgerSnapshot`、`buildInstitutionRows`、`buildTrend`、`buildDistribution`、`rankInstitutionRows`、`recentPendingClues`、`comparePeriodMetrics`。
- `src/domain/report.ts` / `csv.ts`：监管报表结论、`buildDetailCsv`（带 BOM、CRLF、13 列）。
- `src/domain/query.ts`：服务检索过滤、URL 参数解析、周期预设解析（基准日固定 `2026-12-25`）。
- `src/state/RegulationStore.tsx`：启动即用 `SEED_CLIPS` + `detectFindings` 在内存生成全部数据；处置状态写入 `localStorage['changhu-zhiyan:v1:dispositions']`。
- `src/state/AuthStore.tsx` + `src/domain/auth.ts`：演示门禁，只校验非空并写入 `localStorage/sessionStorage['changhu-zhiyan:v1:auth']`。
- 所有页面与若干组件直接依赖 `useRegulation()` 与 `@/domain/catalog` 的静态 Map，无任何网络请求。

### 2.2 页面实际依赖

- `OverviewPage`：近 30 天 `LedgerSnapshot`（metrics/trend/distribution/rows）、近 7 天 `comparePeriodMetrics`、机构排行、最近 5 条待核查线索。
- `LedgerPage`：周期快照、上一周期对比、机构分页、按周期筛选片段、机构抽屉内片段与线索摘要、点击“导出监管报表”生成 `ReportSnapshot`、点击“导出明细清单”生成 CSV。
- `SearchPage`：筛选项（机构/护理员/老人关键字/日期/服务项目/达标状态）、按服务时间倒序结果、分页、每条片段有效疑点与定位回放链接。
- `CluesPage`：四类疑点全局有效数量、类型/机构/核查状态/整改状态/日期/编号或老人姓名筛选、分页、处理抽屉、状态流转按钮。
- `ReplayPage`：片段下拉切换、`clip.frames/actions/scene`、规则、`evaluateClip` 结果、该片段所有线索（含已排除）、`processFinding` 操作。
- `AppShell`：顶栏“数据截止 `DEMO_NOW`”；登录后路由守卫 `RequireAuth` 读取 `useAuth().session`。

### 2.3 本机环境与现状约束

- Python `3.13.2` 可直接使用；MySQL `8.0.44` 已安装，空库 `CareSight` 已创建且无需建库。
- 项目根目录为 Vite 前端；`node_modules/.bin/vite-node` 已存在（Vitest 依赖），可用于一次性导出种子夹具。
- 现有构建与 60 项单元测试全部通过，UI 细节（蓝白配色、纯文字状态标签、时间轴对齐、分页 10/20、纯数字线索编号、`已整改` 文案等）均已定型，本次不改变视觉与交互，只替换数据来源。
- 现有测试 `src/test/{auth,engine,ledger,query,seed}.test.ts` 覆盖了规则与统计口径，可作为 Python 端迁移对账基准。

## 3. 关键架构决策

1. **后端为唯一数据源**：删除前端 `RegulationProvider` 运行时、`SEED_CLIPS`、前端规则/统计/报表/CSV 计算；前端只保留静态展示标签、格式化函数与 URL 参数工具。
2. **认证**：Django Session + CSRF，`/api/v1/auth/*`；Vite 开发环境通过代理保持同源，不引入 JWT 与 CORS 配置。
3. **API 前缀与风格**：统一 `/api/v1/`，JSON；列表分页统一 `{ count, page, page_size, total_pages, results }`；错误统一 `{ message, errors? }` + 合适 HTTP 状态码（400/401/403/404/409/500）。
4. **DTO 兼容现有前端**：API 字段名/枚举值沿用现有 TS 类型与展示字符串（如 `serviceStart: '2026-12-25 09:10'`、`updatedAt: 'YYYY-MM-DD HH:mm'`、ID 仍为字符串 `inst-qinghe` / `KP-001` / 线索编号字符串 `"0"`、`"1"`）；前端枚举标签与格式化函数继续复用。
5. **线索编号**：数据库保存 `code`（唯一正整数，从 0 开始），按现有默认列表顺序（服务时间倒序、`focus_sec` 升序、疑点类型固定顺序）一次性分配；API 序列化为字符串 `id = str(code)`，保证与现有搜索/回放深链兼容。
6. **统计基准日**：沿用演示数据截止日 `2026-12-25`（`DATA_CUTOFF_DATE`，`DEMO_NOW` 为 `2026-12-25 18:00`），由后端配置并通过 `/meta/` 返回给顶栏；避免按系统当前日期计算导致演示数据落空，后续接入真实数据时可改为配置/最新数据日期。
7. **分页由后端执行**：默认 `page_size=10`，仅允许 `10/20`（其他值回退 10）；筛选/周期/每页条数变化时前端重置 `page=1`。
8. **旧本地数据不迁移**：忽略并清理旧键 `changhu-zhiyan:v1:auth`、`changhu-zhiyan:v1:dispositions`；认证状态以 `/auth/me/` 为准，线索状态以 MySQL 为准。

## 4. 后端目录、依赖与配置

新增 `backend/` 目录（前端仍在根目录）：

```text
backend/
├─ manage.py
├─ requirements.txt
├─ .env.example              # 提交示例；backend/.env 本地实际配置，加入 .gitignore
├─ config/
│  ├─ __init__.py            # pymysql.install_as_MySQLdb()
│  ├─ settings.py
│  ├─ urls.py                # /api/v1/ 聚合路由
│  ├─ asgi.py / wsgi.py
└─ apps/
   ├─ accounts/
   │  ├─ models.py           # 自定义 User
   │  ├─ serializers.py / views.py / urls.py
   │  └─ migrations/
   └─ regulation/
      ├─ models.py
      ├─ serializers.py
      ├─ views.py / urls.py
      ├─ services/
      │  ├─ periods.py       # 周期解析与比较区间
      │  ├─ compliance.py    # 规则评估、疑点生成、状态机、可用动作、兼容 JS 的舍入
      │  ├─ ledger.py        # 统计指标、机构行、趋势、分布、排行、最近待核查
      │  ├─ reports.py       # 报表快照、结论、CSV 序列化
      │  └─ seed.py          # 夹具导入、初始处置生成
      ├─ management/commands/seed_demo.py
      ├─ fixtures/demo_seed.json
      ├─ migrations/
      └─ tests/
```

依赖（`backend/requirements.txt`）：

- `Django>=5.2,<5.3`（LTS，支持 Python 3.13）
- `djangorestframework>=3.16,<4`
- `PyMySQL[rsa]>=1.1`（纯 Python 驱动，Windows 无需编译；`config/__init__.py` 调用 `pymysql.install_as_MySQLdb()`）
- `python-dotenv>=1.0`（读取 `backend/.env`）

`settings.py` 关键配置：

- 环境变量：`DJANGO_SECRET_KEY`、`DJANGO_DEBUG`、`DJANGO_ALLOWED_HOSTS`、`DB_NAME=CareSight`、`DB_USER`、`DB_PASSWORD`、`DB_HOST=127.0.0.1`、`DB_PORT=3306`、`SEED_ADMIN_USERNAME`、`SEED_ADMIN_PASSWORD`。
- `DATABASES['default']` 使用 MySQL，`OPTIONS={'charset': 'utf8mb4'}`；首次 `migrate` 前确认 `CareSight` 库为 `utf8mb4`（若需要仅调整库默认字符集，不重建库）。
- `AUTH_USER_MODEL = 'accounts.User'`；`LANGUAGE_CODE='zh-hans'`、`TIME_ZONE='Asia/Shanghai'`、`USE_TZ=True`。
- DRF 默认：`DEFAULT_AUTHENTICATION_CLASSES=['rest_framework.authentication.SessionAuthentication']`、`DEFAULT_PERMISSION_CLASSES=['rest_framework.permissions.IsAuthenticated']`；仅 `auth/csrf`、`auth/login` 允许匿名。
- Session Cookie：`SESSION_COOKIE_HTTPONLY=True`、`SESSION_COOKIE_SAMESITE='Lax'`、`CSRF_COOKIE_SAMESITE='Lax'`、`CSRF_COOKIE_HTTPONLY=False`（前端需读 `csrftoken` 写请求头）；`SESSION_COOKIE_SECURE` 由环境变量控制（开发为 `False`）。
- 配置常量：`DATA_CUTOFF_DATE='2026-12-25'`、`DATA_CUTOFF_NOW='2026-12-25 18:00'`。
- `.env.example` 默认提供 `DB_NAME=CareSight`、`SEED_ADMIN_USERNAME=admin`、`SEED_ADMIN_PASSWORD=CareSight@2026`（本地 `backend/.env` 可修改密码，不提交到版本库）。
- `.gitignore` 增加 `backend/.venv/`、`backend/.env`、`__pycache__/`、`*.pyc`。

## 5. 数据模型与迁移

创建两个 app 的初始迁移，在空库 `CareSight` 执行 `migrate`（不删除/重建数据库）。

### 5.1 `accounts.User`

- 继承 `AbstractUser`（内置用户名唯一、密码哈希、权限字段）。
- 增加 `display_name = CharField(max_length=50, default='医保监管员')`、`role = CharField(max_length=30, default='医保监管员')`。

### 5.2 `regulation` 业务表

| 模型 | 关键字段 | 说明 |
| --- | --- | --- |
| `Institution` | `id`(CharField PK, 如 `inst-qinghe`)、`name`、`short_name`、`district`、`sort_order` | 6 家机构，按 `sort_order` 返回保持原顺序 |
| `Caregiver` | `id`(PK, `cg-0101`)、`name`、`institution` FK、`title`、`sort_order` | 与机构关联 |
| `Elder` | `id`(PK, `el-0101`)、`name`、`institution` FK、`care_level`、`gender`、`age`、`sort_order` | 与机构关联 |
| `ServiceItem` | `id`(PK, `feeding` 等)、`name`、`category`、`short_name`、`sort_order` | 6 个服务项目 |
| `ServiceRule` | `service_item` OneToOne、`min_minutes` Decimal(5,1)、`min_effective_ratio` Decimal(4,3)、`max_idle_sec`、`clause` | 每项目一条 |
| `RequiredAction` | `rule` FK(related_name=`required_actions`)、`action_code`、`label`、`is_core`、`sort_order` | 唯一约束 `(rule, action_code)` |
| `ServiceClip` | `id`(PK, `KP-001`)、`institution`/`caregiver`/`elder`/`service_item` FK、`scene_type`、`service_start`(DateTimeField, db_index)、`actual_minutes` Decimal(5,1)、`clip_duration` Float、`frames` JSON、`actions` JSON、`scene` JSON | 骨架帧约 200 帧/片段，MySQL 8 JSON 足够；接口输出时间格式化为 `YYYY-MM-DD HH:mm` |
| `Clue` | `code`(PositiveInteger, unique, 从 0)、`clip` FK(related_name=`clues`)、`type`、`severity`、`title`、`rule_clause`、`evidence` Text、`evidence_start`/`evidence_end`/`focus_sec` Float、`metrics` JSON、`review_status`(默认 `pending`)、`rectify_status`(nullable)、`updated_at`(nullable DateTimeField)、`updated_by` FK(User, null) | 索引 `(clip, code)`、`type`、`review_status`；CheckConstraint 约束 `pending/dismissed` 时 `rectify_status IS NULL`，`confirmed` 时非空；`review_status='confirmed' & rectify_status IS NULL` 不允许 |
| `ClueActionLog` | `clue` FK(related_name=`logs`)、`action`、`from_review`、`from_rectify`、`to_review`、`to_rectify`、`actor` FK(User, null)、`created_at` | 记录每次确认/排除/开始整改/完成整改，供审计，首期不展示 |

枚举值直接沿用现有字符串：`type ∈ no_service/short_duration/missing_action/suspected_posing`、`severity ∈ medium/high`、`review_status ∈ pending/confirmed/dismissed`、`rectify_status ∈ pending/in_progress/closed`。

## 6. 规则引擎、统计与数据导入

### 6.1 导出种子夹具（一次性）

- 在实施初期新增临时脚本 `scripts/export-seed.ts`，用 `node_modules/.bin/vite-node` 运行，读取 `INSTITUTIONS/CAREGIVERS/ELDERS/SERVICE_ITEMS`、`SERVICE_RULES`、`SEED_CLIPS` 并写出 `backend/apps/regulation/fixtures/demo_seed.json`：
  - `catalog`：机构/护理员/老人/服务项目/规则（含 requiredActions、阈值、clause）。
  - `clips`：36 条完整片段（含 `frames`、`actions`、`scene`、`serviceStart`、`actualMinutes`、`clipDuration` 等）。
  - **不导出** findings 与 dispositions，由 Python 引擎重新生成，确保后端是判定唯一来源。
- 导出后校验 JSON 中片段数量 36、ID 连续 `KP-001`–`KP-036`、字段完整；随后删除临时导出脚本（夹具作为后端固定数据提交）。

### 6.2 Python 规则与统计模块

逐函数移植现有 TS 逻辑，保持输出数值、文案、排序完全一致：

- `services/compliance.py`：
  - `evaluate_clip(clip, rule)`：区间裁剪/合并、有效秒数、有效占比、最大连续空档、各动作累计秒数、缺失动作（阈值 1.5 秒）、`duration_met`/`ratio_met`/`idle_met`。
  - `detect_clip_findings` / `detect_findings`：四类疑点（未服务优先不重复定性、时长不足、动作缺失、疑似摆拍）、严重度规则、证据文案与 `metrics` 键值、`focus_sec/evidence_start/evidence_end`；线索按（服务时间倒序、focusSec 升序、类型固定顺序）排序并分配 `code=0..N-1`。
  - JS 兼容舍入：实现 `js_round_1`（正数等价 `Math.floor(x*10+0.5)/10`），避免 Python `round` 银行家舍入导致证据数值差异；中文标点、空格、`fmt`/`fmtClock` 格式逐字保持一致。
  - `transition_disposition`、`available_disposition_actions`、`compliance_from_findings`/`effective_status`。
- `services/ledger.py`：`compute_metrics`、`build_institution_rows`、`build_trend`（7 桶等分公式与日期标签）、`build_distribution`、`resolve_rectify_ledger` 优先级（待核查→待整改→整改中→已整改→无需整改）、`rank_institution_rows`、`recent_pending_clues`；所有比率返回 `null` 表示无分母（JSON `null`），百分比格式仍由前端 `formatPercent` 处理。
- `services/periods.py`：`7d/30d/month/week/custom` 预设解析（基于 `DATA_CUTOFF_DATE`，标签分别为 `近 7 天/近 30 天/本月/本周/自定义周期`），非法自定义周期回退默认近 30 天；等长上一周期计算（`previous_to = from - 1 天`）。
- `services/reports.py`：`build_report_conclusions`（与现文案一致：达标情况、主要风险类型、整改完成率、低位机构提示、无数据结论）、`create_report_snapshot`（`generatedAt` 为当前本地时间 `YYYY-MM-DD HH:mm`，标题保持“长期护理保险服务过程监管报表”）、CSV 导出（表头与 `src/domain/csv.ts` 完全一致，UTF-8 BOM `\ufeFF`、`\r\n`、末行换行、单元格转义、`actual_minutes.toFixed(1)`、处置汇总文案、文件名 `长护智眼_服务明细清单_{from}_{to}.csv`）。
- 视图/序列化层只做查询、调用 service、序列化；线索处置接口在 `transaction.atomic()` + `select_for_update()` 内校验并执行状态机，成功后写入 `ClueActionLog`；非法流转返回 409。

### 6.3 管理命令 `seed_demo`

- 行为：
  - 无业务数据时：导入夹具目录、规则、片段；用 Python 引擎生成线索（0 起编号）；复刻现有 `buildInitialDispositions` 的演示初始状态（默认顺序下 `index % 8`：0 已排除、1 已整改、2 整改中、3 待整改、其余待核查；`updatedAt` 使用服务日期 + `['09:10','10:25','11:40','14:15','15:30','16:45']` 轮换）；不改变原始合规判定（由未排除线索决定）。
  - 若已存在业务数据：默认报错退出，提示使用 `--reset`，防止误覆盖人工处置。
  - `--reset`：事务内清空 `ClueActionLog/Clue/ServiceClip` 及目录/规则表并重新导入，恢复初始演示处置；不删除用户。
  - 始终确保 `SEED_ADMIN_USERNAME` 用户存在（不存在则用 `SEED_ADMIN_PASSWORD` 创建；已存在不重置密码）。
- 对账：将现有 `src/test/engine.test.ts`、`seed.test.ts`、`ledger.test.ts` 中的断言迁移为 Django 测试，验证规则判定、线索数量/编号、初始处置、指标、机构行、趋势、分布、报表结论、CSV 行列与 TS 版本口径一致；若发现细微浮点/舍入偏差，以现有 TS 输出为基准修正 Python 实现。

## 7. API 契约（`/api/v1/`）

统一约定：除 `auth/csrf`、`auth/login` 外全部要求登录，未登录返回 401 `{message:'未登录或登录已过期'}`；分页响应 `{count, page, page_size, total_pages, results}`；日期参数 `YYYY-MM-DD`，周期参数 `period=7d|30d|month|week|custom&from&to`。

### 7.1 认证

| 方法 | 路径 | 请求 | 响应 |
| --- | --- | --- | --- |
| GET | `/auth/csrf/` | — | 200 `{ok:true}`，`@ensure_csrf_cookie` 写入 `csrftoken` Cookie |
| POST | `/auth/login/` | `{username, password, remember}` | 成功 200 `{session:{username, displayName, role, loginAt}}`；`remember=true` 会话有效期 14 天并持久 Cookie，`false` 为浏览器会话 Cookie；空输入/凭证错误 400/401 `{message}`（提示与现前端一致：“请输入用户名 / 手机号”“请输入密码”“账号或密码不正确”） |
| GET | `/auth/me/` | — | 200 `{session}` 或 401 |
| POST | `/auth/logout/` | — | 200 `{ok:true}`，调用 Django `logout()` 并清会话 Cookie |

`displayName = user.display_name`，`role = user.role`，`loginAt` 为 ISO 时间。

### 7.2 元数据

`GET /meta/`（登录后调用一次）→

```json
{
  "dataCutoff": "2026-12-25 18:00",
  "today": "2026-12-25",
  "institutions": [{"id","name","shortName","district"}],
  "caregivers": [{"id","name","institutionId","title"}],
  "serviceItems": [{"id","name","category","shortName"}],
  "defaultClipId": "KP-036"
}
```

仅用于下拉选项与顶栏截止时间；页面业务列表不依赖前端静态目录数据。

### 7.3 监管总览

`GET /overview/?period=30d`（总览固定近 30 天，可忽略或传相同参数）→ `OverviewResponse`：

- `period`: `{preset, from, to, label, rangeLabel}`
- `metrics`: `LedgerMetrics`（`clipCount, compliantCount, suspectCount, violationCount, complianceRate, activeClueCount, clueCounts, pendingReview, confirmedCount, rectification{pending,in_progress,closed}, rectificationTotal, rectifyRate`）
- `institutionCount`、`serviceTypeCount`
- `momentum`: `{from, to, previousFrom, previousTo, current: LedgerMetrics, previous: LedgerMetrics}`（固定近 7 天及其上一周期）
- `trend`: 近 30 天 7 桶 `TrendPoint[]`
- `distribution`: 四类 `ClueDistributionItem[]`（`type,label,count,ratio`）
- `ranking`: 按合规率降序（空值最后）、服务量降序、机构名升序的 `InstitutionRow[]`
- `recentPendingClues`: 最近 5 条 `ClueDTO`（待核查，按服务时间倒序、类型顺序）

### 7.4 监管台账、报表与导出

- `GET /ledger/?period=30d&page=1&page_size=10` →

```json
{
  "period": {"preset","from","to","label","rangeLabel"},
  "metrics": {"...LedgerMetrics"},
  "comparison": {
    "from","to","previousFrom","previousTo",
    "current": {"...LedgerMetrics"},
    "previous": {"...LedgerMetrics"}
  },
  "rows": {"count": 6, "page": 1, "page_size": 10, "total_pages": 1, "results": [{"...InstitutionRow"}]}
}
```

`InstitutionRow` 保留现有全部字段：机构信息、`LedgerMetrics` 各字段、`rectifyKey/rectifyLabel`。

- `GET /ledger/institutions/{institution_id}/clips/?period=30d` → `{ "results": ClipSummary[] }`，按 `serviceStart` 降序；用于机构明细抽屉（每条需 `effectiveStatus`、`activeClues`、`hasAnyClue`、`activeClueCount`）。
- `GET /reports/ledger/?period=30d` → `ReportSnapshot`（`title, period, generatedAt, metrics, rows(全部机构，不分页), distribution, conclusions[]`），字段与 `ReportSnapshot` 一致；报表弹窗直接渲染。
- `GET /ledger/export/?period=30d` → `text/csv; charset=utf-8`，`Content-Disposition: attachment; filename*=UTF-8''...`，返回带 BOM 的明细 CSV（与现导出内容一致）。

### 7.5 服务检索与回放

- `GET /clips/?inst=&cg=&elder=&from=&to=&svc=&status=&page=1&page_size=10`：
  - 重复 `normalizeSearchFilters` 规则：无效机构/项目忽略，护理员必须属于所选机构，老人关键字 trim 后包含匹配（忽略大小写），日期按 `serviceStart` 日期闭区间，`status ∈ compliant/suspect/violation`；开始日期晚于结束日期返回 400 `{message:'开始日期不能晚于结束日期'}`。
  - 按 `service_start` 降序；返回分页 `ClipSummary`。
- `GET /clips/options/` → `{ "defaultClipId": "...", "results": ClipSummary[] }`（至少含 `id, serviceStart, elderName, serviceShortName, institutionShortName` 供回放切换下拉）。
- `GET /clips/{id}/` → `ClipDetail`：

```json
{
  "clip": { "id","institutionId","caregiverId","elderId","serviceId","sceneType","serviceStart","actualMinutes","clipDuration","frames","actions","scene" },
  "context": { "institutionName","institutionShortName","caregiverName","elderName","elderCareLevel","serviceName","serviceShortName" },
  "rule": { "serviceId","requiredActions":[{"action","label","core"}],"minMinutes","minEffectiveRatio","maxIdleSec","clause" },
  "evaluation": { "clipId","effectiveSeconds","effectiveRatio","maxIdleGap":{"start","end","length"},"actionSeconds":{},"missingActions":[],"durationMet","ratioMet","idleMet" },
  "findings": [ClueDTO...]
}
```

片段不存在返回 404 `{message:'服务片段不存在'}`。

### 7.6 疑点线索

- `GET /clues/?keyword=&type=&institution=&clip=&review=&rectify=&from=&to=&page=1&page_size=10`：

```json
{
  "counts": {"no_service": 0, "short_duration": 0, "missing_action": 0, "suspected_posing": 0},
  "count": 12, "page": 1, "page_size": 10, "total_pages": 2,
  "results": [ClueDTO...]
}
```

  - `counts` 为全库未排除线索按类型计数（与现四张类型卡一致，不受当前筛选影响）。
  - 筛选：`type`；`institution`（按片段机构）；`clip`（片段 ID）；`review`（`pending/confirmed/dismissed`）；`rectify`（`pending/in_progress/closed/none`）；`from/to`（服务日期闭区间，非法范围 400）；`keyword` 精确匹配纯数字线索编号 `code` 或模糊匹配老人姓名（忽略大小写）。空字符串参数忽略。
  - 排序：服务时间倒序、`focus_sec` 升序、疑点类型固定顺序、`code` 升序；`page_size` 仅 10/20。
- `ClueDTO` 字段：`id`（字符串数字）、`clipId`、`type`、`severity`、`title`、`ruleClause`、`evidence`、`evidenceStart`、`evidenceEnd`、`focusSec`、`metrics`、`review`、`rectification`（无则省略或 `null`，前端按可选处理）、`updatedAt`、`availableActions`（`confirm/dismiss/start_rectify/close_rectify`），并内嵌 `clip` 摘要：`serviceStart`、`institutionId/institutionName/institutionShortName`、`caregiverId/caregiverName`、`elderId/elderName/elderCareLevel`、`serviceId/serviceName/serviceShortName`、`actualMinutes`、`clipDuration`。
- `POST /clues/{id}/disposition/`：请求 `{action}`；`id` 为数字线索编号；仅允许合法流转：待核查→确认（进入待整改）/排除；确认待整改→开始整改；整改中→完成整改。成功 200 返回更新后的 `ClueDTO`（含新 `updatedAt` 与 `availableActions`）；非法流转 409 `{message:'当前状态不允许该操作'}`；不存在 404；非法 action 400。需 CSRF。

### 7.7 `ClipSummary` 字段

`id, institutionId, institutionName, institutionShortName, district, caregiverId, caregiverName, elderId, elderName, elderCareLevel, serviceId, serviceName, serviceShortName, sceneType, serviceStart, actualMinutes, clipDuration, effectiveStatus, activeClueCount, activeClues[{id,type,title,focusSec}], hasAnyClue`。线索按类型固定顺序返回，前端用 `activeClues[0]` 生成 `/replay/{clipId}?t={focusSec}&clue={id}` 深链。

## 8. 前端改造

### 8.1 网络层与共享状态

新增：

- `src/api/client.ts`：`apiFetch<T>`（前缀 `/api/v1`、`credentials:'same-origin'`、JSON、自动读取 `csrftoken` Cookie 写入 `X-CSRFToken`、可传 `AbortSignal`、解析 `{message}` 为 `ApiError`）；`apiDownload(path)` 返回 `{blob, filename}`；401 统一触发认证失效事件/回调。
- `src/api/dto.ts`（或整理后的 `src/domain/types.ts`）：定义上文所有 DTO（`LedgerMetrics`、`InstitutionRow`、`TrendPoint`、`ClueDistributionItem`、`ResolvedPeriod`、`PeriodComparison`、`ClipSummary`、`ClueDTO`、`ClipDetail`、`OverviewResponse`、`MetaResponse`、`ReportSnapshot`、`Paged<T>`、`DispositionAction` 等）及枚举联合类型。
- `src/api/endpoints.ts`：按资源封装 `authApi`、`metaApi`、`overviewApi`、`ledgerApi`、`clipsApi`、`cluesApi`、`reportsApi`。
- `src/hooks/useRequest.ts`（轻量）：统一管理 loading/error/data/refetch 与请求竞态（AbortController 或递增请求序号）；不引入额外状态管理库。

改造 `src/state/AuthStore.tsx`：

- 状态改为 `{status: 'loading' | 'authenticated' | 'anonymous', session}`；挂载时先 `GET /auth/csrf/` 再 `GET /auth/me/`，401 置匿名；卸载/清理旧键 `changhu-zhiyan:v1:auth`（`localStorage` 与 `sessionStorage`）。
- `login(username, password, remember)` 改为异步 `Promise<LoginResult>`：前端仍先做非空校验（保留原错误文案），随后 POST `/auth/login/`，成功后写入 session 并返回 `{ok:true}`；失败返回后端 `message`（如“账号或密码不正确”）。
- `logout()` 改为异步 POST `/auth/logout/`，无论请求成败都清空客户端 session；`AppShell` 退出后跳转 `/login`。
- 移除 `DEFAULT_IDENTITY` 服务端身份伪造；`AuthSession` 字段保持一致。

`App.tsx` 的 `RequireAuth`：

- `status === 'loading'` 时渲染轻量加载占位（不渲染业务页面、不跳转）；
- `anonymous` 时才跳转 `/login` 并保留 `state.from`；登录成功后的 `sanitizeRedirect` 深链回跳保持不变。

新增 `src/state/MetaStore.tsx`（或 `MetaProvider`）：

- 登录后（`AppShell` 内或认证成功时）加载 `/meta/`，向下提供 `institutions/caregivers/serviceItems/defaultClipId/dataCutoff` 及 Map；`AppShell` 顶栏“数据截止”改用 `meta.dataCutoff`（移除 `DEMO_NOW` 引用）；`SearchPage` 机构/护理员/项目下拉改用 meta 数据。

`main.tsx`：

- 移除 `RegulationProvider`，改为 `AuthProvider` + `MetaProvider`（或由 `AppShell` 加载 meta）包裹；保留样式导入顺序。

### 8.2 页面逐页改造

- **LoginPage**：
  - `handleSubmit` 改为异步，提交中禁用按钮并显示“登录中…”；错误展示后端返回或本地非空提示；成功后由 `session` 变化触发 `Navigate` 回跳；
  - 协议弹窗与忘记密码提示更新为真实服务口径：删除“输入任意用户名与密码即可登录体验”“所有数据均存储在当前浏览器本地”等描述，改为“登录状态由服务器会话保存，密码经加密传输、不保存于浏览器”等；忘记密码提示改为“请联系平台管理员重置密码”；保留协议弹窗样式与无障碍属性。
- **OverviewPage**：改为请求 `overviewApi.get()`；渲染 `metrics/trend/distribution/ranking/recentPendingClues/momentum`；KPI 文案中机构数/项目类型数直接取响应字段；最近线索渲染内嵌的 `clip` 字段，不再查本地 Map；增加加载骨架与错误重试状态。
- **LedgerPage**：
  - 周期选择仍由 `parsePeriodParams/periodToParams` 维护 URL（仅保留解析与序列化工具）；请求 `ledgerApi.get({period, page, pageSize})`；
  - 表格数据来自 `rows.results`，分页使用服务端 `count/page/page_size`；周期/页大小变化回到第 1 页并关闭抽屉；
  - 抽屉打开时按所选机构+周期请求 `/ledger/institutions/{id}/clips/`，渲染 `ClipSummary` 的 `effectiveStatus/activeClues` 与回放链接；
  - 报表弹窗：点击后请求 `/reports/ledger/?period=` 并打开 `Modal`（按钮加载态 + 失败提示），`ReportSheet` 继续接收 `ReportSnapshot`；
  - 导出明细清单：请求 CSV blob，按响应文件名（回退 `长护智眼_服务明细清单_{from}_{to}.csv`）触发浏览器下载；
  - 所有请求失败显示可重试错误条，不残留空白页面。
- **SearchPage**：
  - 删除本地 `filterClips/sort/effectiveStatus/activeFindingsForClip`；下拉来自 meta；提交后应用筛选并回到第 1 页，请求 `clipsApi.search({...filters, page, pageSize})`；
  - 表格与移动端卡片改用 `ClipSummary` 字段（`serviceName/elderName/institutionName/caregiverName/effectiveStatus/activeClues`）；“定位回放”链接由 `activeClues[0]` 生成；
  - 日期范围校验保留前端即时提示，同时处理后端 400 文案；URL 查询参数与现在兼容。
- **CluesPage**：
  - 请求 `cluesApi.list({...filters, clip: clipFilter, page, pageSize})`，筛选/分页变化触发请求（可对关键字输入做 200–300ms 防抖或仅在状态变化时请求；日期非法时不请求并显示现有错误）；
  - 四张类型卡使用响应 `counts`；筛选底部“筛选命中/当前共”使用响应总数（`count`）；分页使用服务端分页；
  - 表格/抽屉数据来自 `ClueDTO` 内嵌 `clip` 字段；`ClueEvidenceCard` 改为接收 `ClueDTO` + 最小片段信息 `{id, serviceStart}`，操作按钮使用 `availableActions`；
  - `onProcess` 调用 `POST /clues/{id}/disposition/`，提交中禁用对应操作；成功后更新选中线索、重新请求当前页与 `counts`（若当前页因筛选变化变空则回到上一有效页）；失败显示行内错误；
  - 深链 `?keyword=`、`?clip=` 与重置筛选行为保持。
- **ReplayPage**：
  - 改为请求 `clipsApi.detail(id)`；路由无 `clipId` 时先取 `options.defaultClipId` 再跳转/加载；切换下拉使用 `clipsApi.options()`；片段不存在显示现有空状态；
  - `clip.frames/actions/scene`、`rule`、`evaluation`、`findings`（含已排除）全部来自 `ClipDetail`；删除本地 `evaluateClip/effectiveStatusOf/activeFindingsForClip` 计算；
  - `processFinding` 调用后端处置接口，成功后重新请求当前片段详情（或局部更新 findings）以刷新状态标签与按钮；
  - 时间轴、回放、证据定位、`RuleChecklist` 等组件接口保持兼容（`ClipEvaluation/Rule/Clue` 形状不变）；`ClueEvidenceCard` 用 `availableActions` 决定按钮。
- **通用分页**：`Pagination.tsx` 保持受控 props（`total/page/pageSize/onPageChange/onPageSizeChange`），页面使用服务端返回值；可移除仅客户端分页用的 `useListPagination`（若无其他调用）。

### 8.3 清理前端旧运行时代码与测试

删除/改造（迁移完成后）：

- 删除：`src/state/RegulationStore.tsx`、`src/domain/seed.ts`、`src/domain/skeleton/compile.ts`、`src/domain/skeleton/poses.ts`、`src/domain/compliance/engine.ts`、`src/domain/compliance/rules.ts`、`src/domain/ledger.ts`、`src/domain/report.ts`、`src/domain/csv.ts`。
- 精简 `src/domain/catalog.ts`：只保留 `CLUE_TYPE_LABEL/ORDER/SHORT`、`COMPLIANCE_LABEL/REVIEW_LABEL/RECTIFY_LABEL` 等静态文案，移除硬编码机构/人员/项目/规则数据（改由 meta/API 提供）。
- 精简 `src/domain/query.ts`：保留 `SearchFilters` 类型、URL 参数解析/归一化/序列化、日期格式校验、`PeriodSelection/PeriodPreset` 与周期 URL 工具；删除本地过滤/周期基准日计算（以后端返回 `period` 为准）。
- `src/domain/types.ts` 删除演示数据生成相关常量（保留 `FPS/FRAME_STEP/JOINT_NAMES/BONES` 等渲染常量）；`format.ts` 继续保留展示格式化函数；`StatusBadge` 仍用静态文案。
- 前端测试改造：
  - 删除 `src/test/{seed,engine,ledger,query}.test.ts`（业务断言迁至 Django 测试）；
  - 重写 `src/test/auth.test.ts` 覆盖真实登录接口 mock、错误消息、`sanitizeRedirect`、`isAuthSession`；
  - 新增 API 客户端/CSRF 头/错误解析/分页/周期参数工具等单测，保持 `npm test` 全部通过；
  - 可视需要保留少量 DTO 兼容性测试。

### 8.4 开发代理

`vite.config.ts` 增加：

```ts
server: {
  proxy: {
    '/api': {
      target: 'http://127.0.0.1:8000',
      changeOrigin: false,
    },
  },
}
```

开发时前端 `http://localhost:5173` 发出的 `/api/*` 转发至 Django `runserver 127.0.0.1:8000`，Cookie 与 CSRF 同源生效；生产部署时由同一域名反向代理 `/api` 到 Django 并提供 `dist` 静态文件（本计划不新增 Nginx 配置文件）。

## 9. 实施顺序

1. **后端脚手架**：创建 `backend/`、虚拟环境 `backend/.venv`、安装依赖、`.env.example`/`.env`、`config`、`accounts`、`regulation` app；`manage.py check`。
2. **模型与迁移**：编写 `accounts.User`、业务模型；生成并执行初始迁移到 `CareSight`；验证表结构与字符集。
3. **导出夹具**：写临时导出脚本，使用 `vite-node` 生成 `backend/apps/regulation/fixtures/demo_seed.json`，校验字段与数量后删除脚本。
4. **Python 业务服务与命令**：移植 `compliance.py`、`ledger.py`、`periods.py`、`reports.py`、`seed.py`，实现 `seed_demo`；运行 `python manage.py seed_demo` 并完成 TS 对账测试。
5. **实现 API**：认证、元数据、总览、台账/机构明细/报表/CSV、检索/回放、线索列表与处置接口；补齐后端测试（含 CSRF、权限、分页、状态机、错误码）。
6. **前端网络层与认证**：`client.ts/dto/endpoints/hooks`、重写 `AuthStore`、`RequireAuth`、`LoginPage` 文案与异步提交、`MetaProvider`、`vite.config.ts` 代理。
7. **页面切换**：按 Overview → Ledger → Search → Clues → Replay 顺序替换数据调用，补齐加载/错误/重试状态与分页；组件 props 适配。
8. **清理与测试迁移**：删除旧前端计算模块与演示 store，精简 catalog/query，重写前端单测。
9. **端到端验收与修复**：真实 MySQL 环境下跑完整流程与浏览器自动化验收；清理临时验收依赖与进程。

## 10. 验证与验收

### 10.1 后端

- `python manage.py check`、`python manage.py migrate`、`python manage.py seed_demo --reset` 成功；重复执行 `seed_demo` 在已有数据时报错，不覆盖处置。
- `python manage.py test apps.accounts apps.regulation` 全部通过，覆盖：
  - 认证：正确/错误/空凭证、Session 创建与失效、`remember` 有效期（true=14 天，false=关闭浏览器）、`me`、`logout`、未登录 401、CSRF 缺失 403；
  - 规则与生成：TS 迁移的全部用例（各服务项目规则、未服务/时长不足/动作缺失/疑似摆拍、舍入与证据文案、线索 0 起连续编号与排序）；
  - 处置状态机：所有合法/非法流转、事务与行锁、审计日志、权限、冲突 409、确认/排除后的合规率变化；
  - 统计口径：指标、机构行、整改优先级状态、7 桶趋势、分布、排行、环比与无基线周期、报表结论、CSV 内容（BOM/表头/排序/转义/文件名）；
  - API：分页 10/20、筛选、搜索、日期校验、404、关键字段与现有前端 DTO 一致；回放详情帧/动作/场景/评估返回正确。

### 10.2 前端与端到端

- `npm run build`、`npm test` 通过。
- 启动 `python manage.py runserver` 与 `npm run dev`，用浏览器自动化（Playwright + 本机 Chrome，临时安装验收后移除）验证：
  - 真实登录：错误密码提示“账号或密码不正确”；正确账号登录成功；刷新保持登录；不勾选记住登录状态为会话 Cookie（关闭上下文后失效）；退出后访问业务页跳转 `/login` 并深链回跳；
  - 总览、台账、检索、线索、回放五页数据与执行 `seed_demo` 后的 MySQL 数据一致；总览/台账数字与 TS 基准口径一致；
  - 线索处置（确认、排除、开始整改、完成整改）后刷新页面/新开浏览器状态仍保留在数据库，相关页面合规状态与统计同步变化；线索编号为连续纯数字（0 起），搜索编号精确命中；
  - 台账周期切换、机构明细抽屉、监管报表弹窗、CSV 下载（文件名与内容）、分页 10/20 切换与页码重置；
  - 服务检索筛选/日期校验、移动端卡片分页；回放片段切换、骨架渲染、证据定位、时间轴与顶部进度条对齐；
  - 1440/1024/390 宽度无横向溢出、无控制台报错；旧 `localStorage` 演示登录/处置键不被读取且被清理；后端关闭时页面显示错误重试而不是崩溃。
- 验证完成后停止开发服务器、删除临时 Playwright 依赖，确认 `package.json`/`package-lock.json` 未被验收依赖污染、`backend/.env` 未泄露到仓库。

## 11. 假设与边界

- 本机 MySQL 账号密码由用户在本机 `backend/.env` 中配置；空库 `CareSight` 已存在，实施只执行迁移与数据写入，不删库重建。
- 初始管理员：`SEED_ADMIN_USERNAME=admin`、`SEED_ADMIN_PASSWORD=CareSight@2026`（本地 `.env` 可覆盖；完成后向用户说明登录账号与修改方式）。
- 规则引擎、统计、报表口径、线索初始演示分布以当前 TS 实现为迁移基准，目标为行为与数值一致，不新增或修改业务规则、不调整现有页面视觉与交互（仅更新登录页与协议中与“演示登录/本地存储”相关的文案）。
- 首期不实现 Django Admin、片段上传接口、导入算法、多用户/机构权限隔离、密码找回邮件；这些在后续迭代基于本次模型与 API 扩展。
- 首期不做旧浏览器本地状态迁移；旧处置记录视为演示数据丢弃，MySQL 为唯一数据源。
