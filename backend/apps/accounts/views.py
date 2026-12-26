from datetime import timedelta

from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import NotAuthenticated, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .authentication import SessionAuthentication
from .serializers import serialize_session

REMEMBER_SECONDS = int(timedelta(days=14).total_seconds())


@ensure_csrf_cookie
def csrf_view(request):
    return JsonResponse({'ok': True})


def _enforce_csrf(request):
    # 登录、退出在匿名场景下也需要校验 CSRF，与已登录请求保持同一安全策略。
    SessionAuthentication().enforce_csrf(request)


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def login_view(request):
    try:
        _enforce_csrf(request)
    except PermissionDenied:
        return Response(
            {'message': 'CSRF 校验失败，请刷新页面后重试'},
            status=status.HTTP_403_FORBIDDEN,
        )

    payload = request.data if isinstance(request.data, dict) else {}
    username = payload.get('username')
    password = payload.get('password')
    remember = payload.get('remember', True)
    username = username.strip() if isinstance(username, str) else ''
    password = password if isinstance(password, str) else ''

    if not username:
        return Response({'message': '请输入用户名 / 手机号'}, status=status.HTTP_400_BAD_REQUEST)
    if not password:
        return Response({'message': '请输入密码'}, status=status.HTTP_400_BAD_REQUEST)

    user = authenticate(request, username=username, password=password)
    if user is None:
        return Response({'message': '账号或密码不正确'}, status=status.HTTP_401_UNAUTHORIZED)

    login(request, user)
    if remember is True:
        request.session.set_expiry(REMEMBER_SECONDS)
    else:
        request.session.set_expiry(0)

    login_at = timezone.now().isoformat()
    request.session['login_at'] = login_at
    return Response({'session': serialize_session(user, login_at)})


@api_view(['GET'])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def me_view(request):
    login_at = request.session.get('login_at')
    if not isinstance(login_at, str) or not login_at:
        login_at = timezone.now().isoformat()
        request.session['login_at'] = login_at
    return Response({'session': serialize_session(request.user, login_at)})


@api_view(['POST'])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def logout_view(request):
    logout(request)
    return Response({'ok': True})
