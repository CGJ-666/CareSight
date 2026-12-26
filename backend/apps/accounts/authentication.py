from rest_framework.authentication import SessionAuthentication as DRFSessionAuthentication


class SessionAuthentication(DRFSessionAuthentication):
    """Session 认证；对已登录用户保留 DRF 的 CSRF 校验，并让未登录返回 401。"""

    def authenticate_header(self, request):
        return 'Session'
