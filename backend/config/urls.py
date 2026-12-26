from django.conf import settings
from django.http import JsonResponse
from django.shortcuts import redirect
from django.urls import include, path


def index_view(request):
    # 开发环境直接访问后端根地址时引导到 Vite 前端，避免看到 404。
    if settings.DEBUG:
        return redirect('http://127.0.0.1:5173/')
    return JsonResponse({'name': 'CareSight API', 'api': '/api/v1/'})


urlpatterns = [
    path('', index_view, name='index'),
    path('api/v1/', include('apps.accounts.urls')),
    path('api/v1/', include('apps.regulation.urls')),
]
