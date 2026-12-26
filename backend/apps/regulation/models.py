from django.conf import settings
from django.db import models
from django.db.models import Q


class Institution(models.Model):
    id = models.CharField(max_length=40, primary_key=True)
    name = models.CharField(max_length=80)
    short_name = models.CharField(max_length=40)
    district = models.CharField(max_length=40)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'regulation_institution'
        ordering = ['sort_order']


class Caregiver(models.Model):
    id = models.CharField(max_length=40, primary_key=True)
    name = models.CharField(max_length=40)
    institution = models.ForeignKey(Institution, on_delete=models.CASCADE, related_name='caregivers')
    title = models.CharField(max_length=40)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'regulation_caregiver'
        ordering = ['sort_order']


class Elder(models.Model):
    id = models.CharField(max_length=40, primary_key=True)
    name = models.CharField(max_length=40)
    institution = models.ForeignKey(Institution, on_delete=models.CASCADE, related_name='elders')
    care_level = models.CharField(max_length=30)
    gender = models.CharField(max_length=10)
    age = models.PositiveSmallIntegerField()
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'regulation_elder'
        ordering = ['sort_order']


class ServiceItem(models.Model):
    id = models.CharField(max_length=40, primary_key=True)
    name = models.CharField(max_length=60)
    category = models.CharField(max_length=40)
    short_name = models.CharField(max_length=40)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'regulation_service_item'
        ordering = ['sort_order']


class ServiceRule(models.Model):
    service_item = models.OneToOneField(ServiceItem, on_delete=models.CASCADE, related_name='rule')
    min_minutes = models.DecimalField(max_digits=5, decimal_places=1)
    min_effective_ratio = models.DecimalField(max_digits=4, decimal_places=3)
    max_idle_sec = models.PositiveSmallIntegerField()
    clause = models.CharField(max_length=120)

    class Meta:
        db_table = 'regulation_service_rule'


class RequiredAction(models.Model):
    rule = models.ForeignKey(ServiceRule, on_delete=models.CASCADE, related_name='required_actions')
    action_code = models.CharField(max_length=40)
    label = models.CharField(max_length=40)
    is_core = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'regulation_required_action'
        ordering = ['sort_order']
        constraints = [
            models.UniqueConstraint(fields=['rule', 'action_code'], name='uniq_required_action_per_rule'),
        ]


class ServiceClip(models.Model):
    id = models.CharField(max_length=20, primary_key=True)
    institution = models.ForeignKey(Institution, on_delete=models.CASCADE, related_name='clips')
    caregiver = models.ForeignKey(Caregiver, on_delete=models.CASCADE, related_name='clips')
    elder = models.ForeignKey(Elder, on_delete=models.CASCADE, related_name='clips')
    service_item = models.ForeignKey(ServiceItem, on_delete=models.CASCADE, related_name='clips')
    scene_type = models.CharField(max_length=20)
    service_start = models.DateTimeField(db_index=True)
    actual_minutes = models.DecimalField(max_digits=5, decimal_places=1)
    clip_duration = models.FloatField()
    frames = models.JSONField()
    actions = models.JSONField()
    scene = models.JSONField()

    class Meta:
        db_table = 'regulation_service_clip'
        ordering = ['id']


class Clue(models.Model):
    CLUE_TYPES = [
        ('no_service', '未服务'),
        ('short_duration', '服务时长不足'),
        ('missing_action', '动作缺失'),
        ('suspected_posing', '疑似摆拍'),
    ]
    SEVERITIES = [('medium', '中风险'), ('high', '高风险')]
    REVIEW_STATUSES = [('pending', '待核查'), ('confirmed', '已确认'), ('dismissed', '已排除')]
    RECTIFY_STATUSES = [('pending', '待整改'), ('in_progress', '整改中'), ('closed', '已整改')]

    code = models.PositiveIntegerField(unique=True)
    clip = models.ForeignKey(ServiceClip, on_delete=models.CASCADE, related_name='clues')
    type = models.CharField(max_length=30, choices=CLUE_TYPES)
    severity = models.CharField(max_length=10, choices=SEVERITIES)
    title = models.CharField(max_length=120)
    rule_clause = models.CharField(max_length=120)
    evidence = models.TextField()
    evidence_start = models.FloatField()
    evidence_end = models.FloatField()
    focus_sec = models.FloatField()
    metrics = models.JSONField(default=dict)
    review_status = models.CharField(max_length=20, choices=REVIEW_STATUSES, default='pending')
    rectify_status = models.CharField(max_length=20, choices=RECTIFY_STATUSES, null=True, blank=True)
    updated_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='handled_clues',
    )

    class Meta:
        db_table = 'regulation_clue'
        ordering = ['code']
        indexes = [
            models.Index(fields=['clip', 'code'], name='clue_clip_code_idx'),
            models.Index(fields=['type'], name='clue_type_idx'),
            models.Index(fields=['review_status'], name='clue_review_idx'),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(review_status__in=['pending', 'dismissed'], rectify_status__isnull=True)
                    | Q(review_status='confirmed', rectify_status__isnull=False)
                ),
                name='clue_review_rectify_consistent',
            ),
        ]


class ClueActionLog(models.Model):
    clue = models.ForeignKey(Clue, on_delete=models.CASCADE, related_name='logs')
    action = models.CharField(max_length=30)
    from_review = models.CharField(max_length=20)
    from_rectify = models.CharField(max_length=20, null=True, blank=True)
    to_review = models.CharField(max_length=20)
    to_rectify = models.CharField(max_length=20, null=True, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='clue_action_logs',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'regulation_clue_action_log'
        ordering = ['id']
