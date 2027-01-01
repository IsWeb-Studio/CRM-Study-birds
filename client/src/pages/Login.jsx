import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import LoginScene from '../components/login/LoginScene.jsx';
import LoginSeo from '../seo/LoginSeo.jsx';
import studyBirdsMark from '../assets/login/logo-mark.webp';
import './Login.css';

export default function Login() {
  const { login, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [rejected, setRejected] = useState(0);

  const submit = async event => {
    event.preventDefault();
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      setError(err.message || 'تعذر تسجيل الدخول. حاول مرة أخرى.');
      setRejected(value => value + 1);
    }
  };
  const progress = Math.min(email.length / 14, 1) * 0.4 + Math.min(password.length / 8, 1) * 0.6;

  return (
    <main className="crm-login" dir="rtl">
      <LoginSeo />
      <header className="crm-login-header">
        <a href="https://studybirds.net" className="crm-login-brand" aria-label="Study Birds — الموقع الرئيسي">
          <img src={studyBirdsMark} alt="" width="48" height="48" />
          <span><strong dir="ltr">Study Birds CRM</strong><small>مساحة عمل فريق Study Birds</small></span>
        </a>
        <a className="crm-login-home" href="https://studybirds.net">الموقع الرئيسي <ArrowLeft size={17} aria-hidden="true" /></a>
      </header>
      <LoginScene progress={progress} rejected={rejected}>
        <p className="glass-eyebrow" dir="ltr">Study Birds CRM</p>
        <h1>سعداء بعودتك</h1>
        <p className="glass-hint">سجّل الدخول إلى Study Birds CRM لإدارة الطلاب والاستشارات والقبول الجامعي ومتابعة الطلبات من مكان واحد.</p>
        <form onSubmit={submit} aria-label="تسجيل الدخول" aria-busy={loading}>
          <div>
            <label htmlFor="crm-login-email" className="glass-label">البريد الإلكتروني</label>
            <div className="glass-box">
              <input id="crm-login-email" className="glass-input" name="email" type="email" autoComplete="username" placeholder=" " value={email} onChange={event => { setEmail(event.target.value); setError(''); }} required />
            </div>
          </div>
          <div>
            <label htmlFor="crm-login-password" className="glass-label">كلمة المرور</label>
            <div className="glass-box">
              <input id="crm-login-password" className="glass-input" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={event => { setPassword(event.target.value); setError(''); }} aria-invalid={error ? true : undefined} aria-describedby={error ? 'crm-login-error' : undefined} required />
              <button className="glass-eye" type="button" aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} aria-pressed={show} onClick={() => setShow(value => !value)}>
                {show ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
              </button>
            </div>
            {error && <p id="crm-login-error" className="glass-error" role="alert">{error}</p>}
          </div>
          <button className="glass-button" disabled={loading} type="submit">
            {loading ? 'جارٍ تسجيل الدخول…' : <>تسجيل الدخول <ArrowLeft size={18} aria-hidden="true" /></>}
          </button>
        </form>
        <p className="glass-support">إذا كنت تحتاج مساعدة في الدخول، تواصل مع مسؤول النظام.</p>
      </LoginScene>
    </main>
  );
}
