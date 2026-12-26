from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    display_name = models.CharField(max_length=50, default='医保监管员')
    role = models.CharField(max_length=30, default='医保监管员')

    class Meta:
        db_table = 'accounts_user'
