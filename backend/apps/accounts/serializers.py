def serialize_session(user, login_at: str) -> dict:
    return {
        'username': user.get_username(),
        'displayName': user.display_name or '医保监管员',
        'role': user.role or '医保监管员',
        'loginAt': login_at,
    }
