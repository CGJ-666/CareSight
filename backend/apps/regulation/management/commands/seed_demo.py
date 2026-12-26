from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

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
from apps.regulation.services.seed import import_demo_data, reset_demo_data


def has_business_data() -> bool:
    return any(
        model.objects.exists()
        for model in [
            Institution,
            Caregiver,
            Elder,
            ServiceItem,
            ServiceRule,
            RequiredAction,
            ServiceClip,
            Clue,
        ]
    )


class Command(BaseCommand):
    help = '导入长护智眼演示数据（目录、服务规则、服务片段、线索与初始处置状态）'

    def add_arguments(self, parser):
        parser.add_argument(
            '--reset',
            action='store_true',
            help='清空全部业务数据并重新导入，不删除用户账号',
        )

    def handle(self, *args, **options):
        reset = bool(options.get('reset'))

        if has_business_data() and not reset:
            raise CommandError('已存在业务数据，如需重新导入请使用 --reset')

        if reset:
            summary = reset_demo_data()
        else:
            summary = import_demo_data()

        username = settings.SEED_ADMIN_USERNAME
        admin = User.objects.filter(username=username).first()
        created_admin = False
        if admin is None:
            User.objects.create_user(
                username=username,
                password=settings.SEED_ADMIN_PASSWORD,
                display_name='医保监管员',
                role='医保监管员',
            )
            created_admin = True

        self.stdout.write(
            self.style.SUCCESS(
                f'导入完成：机构 {summary["institutions"]} 家、护理员 {summary["caregivers"]} 名、'
                f'老人 {summary["elders"]} 位、服务项目 {summary["serviceItems"]} 项、'
                f'片段 {summary["clips"]} 条、线索 {summary["clues"]} 条'
            )
        )
        if created_admin:
            self.stdout.write(f'已创建管理员账号：{username}')
        else:
            self.stdout.write(f'管理员账号已存在：{username}')
