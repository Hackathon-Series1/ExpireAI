import { useState } from 'react';
import { Leaf, Store, Home, Loader2, ArrowLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Field, inputClass, Alert } from '@/components/ui';
import { BUSINESS_CATEGORIES } from '@/lib/types';

type Mode = 'login' | 'register';

export function AuthPage({ initialMode, onBack }: { initialMode?: Mode; onBack?: () => void }) {
  const [mode, setMode] = useState<Mode>(initialMode ?? 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [accountType, setAccountType] = useState<'household' | 'business'>('household');
  const [businessName, setBusinessName] = useState('');
  const [businessCategory, setBusinessCategory] = useState('');
  const [businessLocation, setBusinessLocation] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const validate = () => {
    if (!email.trim() || !/^\S+@\S+\.\S+$/.test(email)) return 'Enter a valid email address.';
    if (password.length < 6) return 'Password must be at least 6 characters.';
    if (mode === 'register' && !fullName.trim()) return 'Enter your full name.';
    if (mode === 'register' && accountType === 'business' && !businessName.trim()) return 'Enter your business name.';
    return '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const v = validate();
    if (v) { setError(v); return; }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) setError(err.message === 'Invalid login credentials' ? 'Incorrect email or password.' : err.message);
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              account_type: accountType,
              business_name: businessName.trim(),
              business_category: businessCategory,
              business_location: businessLocation.trim(),
            },
          },
        });
        if (err) throw err;
        if (data.session) {
          setNotice('Account created. Loading your dashboard…');
        } else {
          setNotice('Account created — please check your email to confirm, then sign in.');
          setMode('login');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong.';
      setError(msg.includes('already registered') ? 'An account with this email already exists. Try signing in.' : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8f4] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          {onBack && (
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 mb-4 transition"
            >
              <ArrowLeft size={15} /> Back to home
            </button>
          )}
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-green-600 text-white shadow-lg shadow-green-600/20 mb-3">
            <Leaf size={28} />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">ExpireSmart</h1>
          <p className="text-sm text-gray-500 mt-1">Track Smarter. Rescue Earlier. Waste Less.</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
          <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl mb-5">
            {(['login', 'register'] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setMode(m); setError(''); setNotice(''); }}
                className={`py-2 rounded-lg text-sm font-medium capitalize transition ${
                  mode === m ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4">
            {mode === 'register' && (
              <>
                <Field label="Full name">
                  <input className={inputClass} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Doe" />
                </Field>
                <div>
                  <span className="block text-sm font-medium text-gray-700 mb-2">Account type</span>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAccountType('household')}
                      className={`flex items-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-medium transition ${
                        accountType === 'household' ? 'border-green-600 bg-green-50 text-green-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      <Home size={18} /> Household
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountType('business')}
                      className={`flex items-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-medium transition ${
                        accountType === 'business' ? 'border-green-600 bg-green-50 text-green-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      <Store size={18} /> Business
                    </button>
                  </div>
                </div>
                {accountType === 'business' && (
                  <div className="space-y-4 rounded-xl bg-gray-50 border border-gray-100 p-4">
                    <Field label="Business name">
                      <input className={inputClass} value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Green Valley Market" />
                    </Field>
                    <Field label="Business category">
                      <select className={inputClass} value={businessCategory} onChange={(e) => setBusinessCategory(e.target.value)}>
                        <option value="">Select category…</option>
                        {BUSINESS_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                    <Field label="Location (optional)">
                      <input className={inputClass} value={businessLocation} onChange={(e) => setBusinessLocation(e.target.value)} placeholder="City, district" />
                    </Field>
                  </div>
                )}
              </>
            )}

            <Field label="Email">
              <input type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 6 characters' : undefined}>
              <input type="password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>

            {error && <Alert kind="error">{error}</Alert>}
            {notice && <Alert kind="info">{notice}</Alert>}

            <Button type="submit" disabled={busy} className="w-full">
              {busy ? <Loader2 className="animate-spin" size={16} /> : null}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </Button>
          </form>
        </div>

        <p className="text-center text-xs text-gray-400 mt-6">
          {mode === 'login' ? 'New to ExpireSmart? Switch to Create account above.' : 'Already registered? Switch to Sign in above.'}
        </p>
      </div>
    </div>
  );
}
