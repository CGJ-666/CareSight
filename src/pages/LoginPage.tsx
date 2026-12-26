import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, Check, Eye, EyeOff } from 'lucide-react';
import { sanitizeRedirect } from '@/domain/auth';
import { useAuth } from '@/state/AuthStore';
import { Modal } from '@/components/ui/Modal';

const AGREEMENT_DOCS = {
  terms: {
    title: '平台使用协议',
    paragraphs: [
      '长护智眼为长期护理保险服务过程监管平台，提供服务机构与护理员的服务片段检索、疑点核查、监管台账与报表导出能力。',
      '使用本平台即表示您同意依法依规使用平台功能，仅用于长期护理保险服务过程监管及相关业务，不将平台内容用于任何商业或违法用途。',
      '平台中的机构、护理员、服务对象及服务记录均为示例或经授权数据，请按数据安全管理要求使用。',
    ],
    note: '请使用平台分配的账号与密码登录，系统将校验账号身份并建立安全会话。',
  },
  privacy: {
    title: '数据安全规范',
    paragraphs: [
      '平台账号、会话与业务数据均存储于后端服务器，浏览器仅在登录时携带会话 Cookie 与 CSRF 校验令牌。',
      '请妥善保管账号密码，不得在公共设备上勾选“记住登录状态”；退出登录后服务端会话立即失效。',
      '平台将记录线索核查、整改处置等操作日志用于审计追溯，操作人信息与处置时间将一并保存。',
    ],
    note: '“记住登录状态”仅延长服务端会话有效期，密码不会保存在浏览器中。',
  },
} as const;

type AgreementKey = keyof typeof AGREEMENT_DOCS;

function LoginBackdrop() {
  return (
    <svg
      className="login-network"
      viewBox="0 0 1024 576"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="rgba(122,145,181,0.2)" strokeWidth="1">
        <path d="M38 328 L184 196 L318 128 L456 164 L608 92" />
        <path d="M184 196 L286 286 L430 350 L566 304 L704 396" />
        <path d="M318 128 L286 286 L352 430 L500 510" />
        <path d="M286 286 L150 430 L38 470" />
        <path d="M430 350 L608 234 L704 92" />
        <path d="M608 234 L744 182 L860 224" />
        <path d="M352 430 L470 46 L608 92" />
        <path d="M566 304 L608 234" />
        <path d="M150 430 L352 430" />
        <path d="M456 164 L430 350" />
        <path d="M500 510 L650 472 L704 396" />
      </g>
      <g fill="rgba(112,137,176,0.38)">
        <circle cx="38" cy="328" r="2" />
        <circle cx="184" cy="196" r="2.2" />
        <circle cx="318" cy="128" r="2" />
        <circle cx="456" cy="164" r="1.8" />
        <circle cx="608" cy="92" r="2" />
        <circle cx="286" cy="286" r="2.2" />
        <circle cx="430" cy="350" r="1.8" />
        <circle cx="566" cy="304" r="2" />
        <circle cx="704" cy="396" r="1.8" />
        <circle cx="352" cy="430" r="2" />
        <circle cx="150" cy="430" r="1.8" />
        <circle cx="500" cy="510" r="2" />
        <circle cx="608" cy="234" r="1.8" />
        <circle cx="744" cy="182" r="1.8" />
        <circle cx="860" cy="224" r="1.6" />
        <circle cx="470" cy="46" r="1.6" />
      </g>
    </svg>
  );
}

export default function LoginPage() {
  const location = useLocation();
  const { status, session, login } = useAuth();
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showForgotHint, setShowForgotHint] = useState(false);
  const [agreementDoc, setAgreementDoc] = useState<AgreementKey | null>(null);

  const redirectState = location.state as { from?: string } | null;
  const redirectTarget = sanitizeRedirect(redirectState?.from);

  if (status === 'loading') {
    return (
      <div className="app-boot" role="status" aria-live="polite">
        <span className="request-spinner" aria-hidden="true" />
        <span>正在验证登录状态…</span>
      </div>
    );
  }

  if (session) {
    return <Navigate to={redirectTarget} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const result = await login(account, password, remember);
    if (!result.ok) {
      setError(result.message);
      setSubmitting(false);
    }
  };

  const activeDoc = agreementDoc ? AGREEMENT_DOCS[agreementDoc] : null;

  return (
    <main className="login-page">
      <LoginBackdrop />

      <div className="login-wordmark" aria-label="长护智眼 CareSight">
        <span className="login-wordmark__cn">长护智眼</span>
        <span className="login-wordmark__en">CareSight</span>
      </div>

      <div className="login-meta" aria-hidden="true">
        <span>Intelligent</span>
        <span>Supervision</span>
        <span>System</span>
      </div>

      <section className="login-panel" aria-label="账号登录">
        <div className="login-card">
          <header className="login-card__head">
            <h1 className="login-card__title">账号登录</h1>
            <p className="login-card__subtitle">统一身份认证 · 安全访问入口</p>
            <span className="login-card__accent" aria-hidden="true" />
          </header>

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="login-input">
              <label className="login-sr-only" htmlFor="login-account">
                用户名 / 手机号
              </label>
              <input
                id="login-account"
                className="login-input__control"
                type="text"
                value={account}
                maxLength={30}
                placeholder="用户名 / 手机号"
                autoComplete="username"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
                onChange={(event) => {
                  setAccount(event.target.value);
                  setError(null);
                }}
              />
            </div>

            <div className="login-input login-input--password">
              <label className="login-sr-only" htmlFor="login-password">
                密码
              </label>
              <input
                id="login-password"
                className="login-input__control"
                type={showPassword ? 'text' : 'password'}
                value={password}
                maxLength={40}
                placeholder="密码"
                autoComplete="current-password"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
              />
              <button
                type="button"
                className="login-input__toggle"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                aria-pressed={showPassword}
                title={showPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {error ? (
              <div className="login-error" id="login-error" role="alert">
                <AlertCircle size={15} aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="login-row">
              <label className="login-remember" htmlFor="login-remember">
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                <span className="login-check" aria-hidden="true">
                  <Check size={12} strokeWidth={3.2} />
                </span>
                记住登录状态
              </label>
              <button
                type="button"
                className="login-forgot"
                aria-expanded={showForgotHint}
                aria-controls="login-forgot-hint"
                onClick={() => setShowForgotHint((value) => !value)}
              >
                忘记密码
              </button>
            </div>

            {showForgotHint ? (
              <p className="login-forgot-hint" id="login-forgot-hint" role="status">
                请联系平台管理员重置密码，初始密码由管理员统一分配。
              </p>
            ) : null}

            <button type="submit" className="login-submit" disabled={submitting}>
              {submitting ? '登录中…' : '登录'}
            </button>
          </form>

          <p className="login-agreement">
            登录即表示同意
            <button
              type="button"
              className="login-agreement__link"
              onClick={() => setAgreementDoc('terms')}
            >
              《平台使用协议》
            </button>
            与
            <button
              type="button"
              className="login-agreement__link"
              onClick={() => setAgreementDoc('privacy')}
            >
              《数据安全规范》
            </button>
          </p>
        </div>
      </section>

      <Modal
        open={agreementDoc !== null}
        onClose={() => setAgreementDoc(null)}
        title={activeDoc?.title ?? ''}
        eyebrow="CareSight · 服务说明"
      >
        {activeDoc ? (
          <div className="login-doc">
            {activeDoc.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            <p className="login-doc__note">{activeDoc.note}</p>
          </div>
        ) : null}
      </Modal>
    </main>
  );
}
