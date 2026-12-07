import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, Mail, User } from 'lucide-react';
import type { AuthState } from '../../shared/ipcTypes';
import { createRendererLogger } from '../lib/logger';

const log = createRendererLogger('AuthForm');

export type AuthMode = 'signin' | 'signup' | 'otp';

interface AuthFormProps {
    initialMode?: AuthMode;
    initialEmail?: string;
    initialFullName?: string;
    onAuthenticated: (authState?: AuthState) => void;
    compact?: boolean;
}

export const AuthForm: React.FC<AuthFormProps> = ({
    initialMode = 'signup',
    initialEmail = '',
    initialFullName = '',
    onAuthenticated,
    compact = false,
}) => {
    const [mode, setMode] = useState<AuthMode>(initialMode);
    const [fullName, setFullName] = useState(initialFullName);
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [otpCode, setOtpCode] = useState('');
    const [otpSent, setOtpSent] = useState(false);
    const [confirmationPending, setConfirmationPending] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [statusMessage, setStatusMessage] = useState('');

    const switchMode = (nextMode: AuthMode) => {
        setMode(nextMode);
        setError('');
        setStatusMessage('');
        setConfirmationPending(false);
        setOtpCode('');
        setOtpSent(false);
    };

    const handlePasswordSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError('');
        setStatusMessage('');

        const trimmedEmail = email.trim();
        const trimmedName = fullName.trim();

        if (!trimmedEmail) {
            setError('Enter your email address.');
            return;
        }
        if (mode === 'signup' && !trimmedName) {
            setError('Enter your full name to create an account.');
            return;
        }
        if (password.length < (mode === 'signup' ? 8 : 1)) {
            setError(mode === 'signup' ? 'Password must be at least 8 characters.' : 'Enter your password.');
            return;
        }

        setBusy(true);
        try {
            if (mode === 'signup') {
                const res = await window.electronAPI.authSignUp(trimmedEmail, password, trimmedName);
                if (!res.success) {
                    setError(res.error || 'Could not create account.');
                    return;
                }
                if (res.needsEmailConfirmation) {
                    setConfirmationPending(true);
                    setStatusMessage(`We sent a confirmation email/code to ${trimmedEmail}. Enter the code below or confirm the email and sign in.`);
                    return;
                }
                onAuthenticated(res.authState);
                return;
            }

            const res = await window.electronAPI.authSignIn(trimmedEmail, password);
            if (!res.success) {
                setError(res.error || 'Sign in failed.');
                return;
            }
            onAuthenticated(res.authState);
        } catch (err) {
            log.error('Authentication submit failed:', err);
            setError('Authentication failed. Check your connection and try again.');
        } finally {
            setBusy(false);
        }
    };

    const handleSendOtp = async () => {
        setError('');
        setStatusMessage('');
        const trimmedEmail = email.trim();
        if (!trimmedEmail) {
            setError('Enter your email address first.');
            return;
        }

        setBusy(true);
        try {
            const res = await window.electronAPI.authSendOtp(trimmedEmail);
            if (!res.success) {
                setError(res.error || 'Could not send login code.');
                return;
            }
            setOtpSent(true);
            setStatusMessage(`Sent a one-time code to ${trimmedEmail}.`);
        } catch (err) {
            log.error('Failed to send login OTP:', err);
            setError('Could not send login code.');
        } finally {
            setBusy(false);
        }
    };

    const handleVerifyCode = async (type: 'email' | 'signup') => {
        setError('');
        setStatusMessage('');
        const trimmedEmail = email.trim();
        const trimmedCode = otpCode.trim();
        if (trimmedCode.length < 6) {
            setError('Enter the 6-digit code from your email.');
            return;
        }

        setBusy(true);
        try {
            const res = await window.electronAPI.authVerifyOtp(trimmedEmail, trimmedCode, type);
            if (!res.success) {
                setError(res.error || 'Verification failed.');
                return;
            }
            onAuthenticated(res.authState);
        } catch (err) {
            log.error('Failed to verify OTP code:', err);
            setError('Verification failed. Check your code and try again.');
        } finally {
            setBusy(false);
        }
    };

    const handleResendConfirmation = async () => {
        setError('');
        setStatusMessage('');
        setBusy(true);
        try {
            const res = await window.electronAPI.authResendConfirmation(email.trim());
            if (!res.success) {
                setError(res.error || 'Could not resend confirmation email.');
                return;
            }
            setStatusMessage(`Confirmation resent to ${email.trim()}.`);
        } catch (err) {
            log.error('Failed to resend confirmation:', err);
            setError('Could not resend confirmation.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className={`w-full ${compact ? 'max-w-sm' : 'max-w-md'} mx-auto space-y-5`}>
            {/* Mode Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-white/[0.03] border border-white/10">
                {(
                    [
                        { id: 'signup', label: 'Create Account' },
                        { id: 'signin', label: 'Sign In' },
                        { id: 'otp', label: 'Email Code' },
                    ] as const
                ).map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => switchMode(tab.id)}
                        disabled={busy}
                        className={`py-2 px-2 rounded-xl text-[11px] font-medium transition-all ${
                            mode === tab.id
                                ? 'bg-accent-primary text-[#020205] font-semibold shadow-sm'
                                : 'text-white/50 hover:text-white hover:bg-white/[0.04]'
                        }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {confirmationPending ? (
                <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                    <div className="space-y-1">
                        <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-accent-primary">
                            Confirm Your Email
                        </div>
                        <p className="text-xs text-white/60 leading-relaxed">
                            {statusMessage || `Check ${email.trim()} for your confirmation link or 6-digit code.`}
                        </p>
                    </div>

                    <div className="space-y-3">
                        <input
                            type="text"
                            inputMode="numeric"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                            placeholder="Enter 6-digit confirmation code"
                            className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-3 text-white text-sm outline-none focus:border-accent-primary/40 placeholder:text-white/20"
                        />
                        <button
                            type="button"
                            onClick={() => handleVerifyCode('signup')}
                            disabled={busy || otpCode.trim().length < 6}
                            className="w-full py-3 rounded-xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center justify-center gap-2"
                        >
                            {busy && <Loader2 size={14} className="animate-spin" />}
                            Confirm &amp; Continue
                        </button>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                        <button
                            type="button"
                            onClick={handleResendConfirmation}
                            disabled={busy}
                            className="text-[11px] text-white/50 hover:text-white transition-colors"
                        >
                            Resend email
                        </button>
                        <button
                            type="button"
                            onClick={() => switchMode('signin')}
                            disabled={busy}
                            className="text-[11px] text-accent-primary hover:underline"
                        >
                            Already confirmed? Sign In
                        </button>
                    </div>
                </div>
            ) : mode === 'otp' ? (
                <div className="space-y-4">
                    <div className="space-y-2">
                        <label className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/60 uppercase block px-1">
                            Email Address
                        </label>
                        <div className="relative">
                            <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@company.com"
                                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40 focus:bg-white/[0.05] transition-all placeholder:text-white/15"
                            />
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleSendOtp}
                        disabled={busy || !email.trim()}
                        className="w-full py-3 rounded-2xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] text-xs font-mono uppercase tracking-widest text-white/80 transition-colors disabled:opacity-40 flex items-center justify-center gap-2"
                    >
                        {busy && <Loader2 size={14} className="animate-spin" />}
                        {otpSent ? 'Resend Code' : 'Send Login Code'}
                    </button>

                    {otpSent && (
                        <div className="space-y-3 pt-1">
                            <div className="relative">
                                <KeyRound size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                                    placeholder="Enter 6-digit code"
                                    className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40 focus:bg-white/[0.05] transition-all placeholder:text-white/15"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => handleVerifyCode('email')}
                                disabled={busy || otpCode.trim().length < 6}
                                className="w-full py-3.5 rounded-2xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center justify-center gap-2"
                            >
                                {busy && <Loader2 size={14} className="animate-spin" />}
                                Verify &amp; Sign In
                            </button>
                        </div>
                    )}
                </div>
            ) : (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                    {mode === 'signup' && (
                        <div className="space-y-2">
                            <label className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/60 uppercase block px-1">
                                Full Name
                            </label>
                            <div className="relative">
                                <User size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                                <input
                                    type="text"
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    placeholder="Your full name"
                                    className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40 focus:bg-white/[0.05] transition-all placeholder:text-white/15"
                                />
                            </div>
                        </div>
                    )}

                    <div className="space-y-2">
                        <label className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/60 uppercase block px-1">
                            Email Address
                        </label>
                        <div className="relative">
                            <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@company.com"
                                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-4 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40 focus:bg-white/[0.05] transition-all placeholder:text-white/15"
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-[10px] font-mono tracking-[0.2em] text-accent-primary/60 uppercase block px-1">
                            Password
                        </label>
                        <div className="relative">
                            <Lock size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-white/25" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl pl-11 pr-11 py-3.5 text-white text-sm outline-none focus:border-accent-primary/40 focus:bg-white/[0.05] transition-all placeholder:text-white/15"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((prev) => !prev)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/70 transition-colors"
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                            >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full py-3.5 rounded-2xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center justify-center gap-2"
                    >
                        {busy && <Loader2 size={14} className="animate-spin" />}
                        {mode === 'signup' ? 'Create Account & Continue' : 'Sign In'}
                    </button>
                </form>
            )}

            {statusMessage && !confirmationPending && (
                <div className="text-emerald-300 text-xs text-center py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                    {statusMessage}
                </div>
            )}

            {error && (
                <div className="text-red-300 text-xs text-center py-2.5 px-3 rounded-xl bg-red-500/10 border border-red-500/20">
                    {error}
                </div>
            )}
        </div>
    );
};

export default AuthForm;
