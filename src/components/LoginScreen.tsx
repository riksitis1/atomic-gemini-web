import { useState, type FormEvent } from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import { GeminiSparkle } from './GeminiSparkle';

interface LoginScreenProps {
  onSuccess: () => void;
}

export function LoginScreen({ onSuccess }: LoginScreenProps) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || submitting) return;

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode })
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? 'Incorrect passcode');
        return;
      }

      onSuccess();
    } catch {
      setError('Unable to reach server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <GeminiSparkle size={36} />
          <h1>Gemini Local</h1>
        </div>
        <p className="login-subtitle">
          Enter your passcode to connect to your PC&apos;s local AI.
        </p>

        <form onSubmit={handleSubmit} className="login-form">
          <div className="login-input-wrap">
            <Lock size={16} className="login-icon" />
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter passcode"
              autoFocus
              disabled={submitting}
              aria-label="Passcode"
            />
            <button
              type="submit"
              className="login-submit"
              disabled={!passcode.trim() || submitting}
              aria-label="Unlock"
            >
              <ArrowRight size={18} />
            </button>
          </div>
          {error && <p className="login-error">{error}</p>}
        </form>
      </div>
    </div>
  );
}
