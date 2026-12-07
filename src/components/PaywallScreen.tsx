import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CreditCard, KeyRound, Loader2, LogOut, RefreshCw, Sparkles } from 'lucide-react';
import type { AppAccessState } from '../../shared/ipcTypes';
import { createRendererLogger } from '../lib/logger';

const log = createRendererLogger('PaywallScreen');

interface PaywallScreenProps {
    accessState: AppAccessState;
    userEmail: string | null;
    onRefreshAccess: () => Promise<void> | void;
    onSignOut: () => Promise<void> | void;
}

const PaywallScreen: React.FC<PaywallScreenProps> = ({
    accessState,
    userEmail,
    onRefreshAccess,
    onSignOut,
}) => {
    const [showCodeInput, setShowCodeInput] = useState(false);
    const [licenseCode, setLicenseCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [pollingPayment, setPollingPayment] = useState(false);
    const [error, setError] = useState('');
    const [statusMessage, setStatusMessage] = useState('');

    useEffect(() => {
        if (!pollingPayment) return;
        const timer = setInterval(() => {
            void onRefreshAccess();
        }, 5000);
        return () => clearInterval(timer);
    }, [pollingPayment, onRefreshAccess]);

    const handleOpenCheckout = async () => {
        setError('');
        setStatusMessage('');
        setBusy(true);
        try {
            const res = await window.electronAPI.openCheckoutUrl();
            if (!res.success) {
                setError(res.error || 'Checkout URL is not configured yet.');
                return;
            }
            setPollingPayment(true);
            setStatusMessage('Checkout opened in your browser. Access will unlock automatically once confirmed.');
        } catch (err) {
            log.error('Failed to open checkout:', err);
            setError('Failed to open checkout page.');
        } finally {
            setBusy(false);
        }
    };

    const handleRedeemCode = async (event: React.FormEvent) => {
        event.preventDefault();
        setError('');
        setStatusMessage('');
        if (!licenseCode.trim()) {
            setError('Enter your access code.');
            return;
        }
        setBusy(true);
        try {
            const res = await window.electronAPI.redeemLicenseCode(licenseCode.trim());
            if (!res.success) {
                setError(res.error || 'Invalid or already used code.');
                return;
            }
            setStatusMessage('Access unlocked!');
            await onRefreshAccess();
        } catch (err) {
            log.error('Code redemption failed:', err);
            setError('Failed to redeem code. Try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[210] bg-[#040407] flex items-center justify-center p-6 font-sans overflow-y-auto">
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <div className="absolute top-[-15%] left-[-10%] w-[55%] h-[55%] bg-accent-primary/15 rounded-full blur-[150px]" />
                <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-indigo-500/10 rounded-full blur-[150px]" />
            </div>

            <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className="relative z-10 w-full max-w-md rounded-[2rem] bg-[#0b0c12]/95 border border-white/10 p-8 shadow-2xl space-y-6"
            >
                <div className="text-center space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-accent-primary/10 border border-accent-primary/20 flex items-center justify-center mx-auto">
                        <Sparkles className="w-5 h-5 text-accent-primary" />
                    </div>
                    <h1 className="text-2xl font-heading font-semibold text-white tracking-tight">
                        {accessState.pricingHeadline || 'Upgrade to Ghost Writer Pro'}
                    </h1>
                    {accessState.pricingAmountLabel && (
                        <div className="inline-block px-3 py-1 rounded-full bg-accent-primary/15 border border-accent-primary/25 text-xs font-semibold text-accent-primary">
                            {accessState.pricingAmountLabel}
                        </div>
                    )}
                    <p className="text-xs text-white/55 leading-relaxed pt-1">
                        {accessState.planStatus === 'expired'
                            ? 'Your trial or subscription period has ended.'
                            : accessState.pricingSubheadline || 'Unlock full access to Ghost Writer.'}
                    </p>
                    {userEmail && (
                        <p className="text-[11px] font-mono text-white/40">
                            {`Signed in as ${userEmail}`}
                        </p>
                    )}
                </div>

                <div className="rounded-2xl bg-white/[0.02] border border-white/5 p-4 space-y-2.5 text-xs text-white/75">
                    {[
                        'Real-time local + cloud meeting & interview assistance',
                        'Speaker-aware live transcript & grounded answers',
                        'Local-first privacy controls & encrypted storage',
                    ].map((item) => (
                        <div key={item} className="flex items-center gap-2.5">
                            <Check size={14} className="text-emerald-400 shrink-0" />
                            <span>{item}</span>
                        </div>
                    ))}
                </div>

                {accessState.checkoutUrl ? (
                    <button
                        type="button"
                        onClick={handleOpenCheckout}
                        disabled={busy}
                        className="w-full py-3.5 rounded-2xl bg-accent-primary text-[#020205] text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-40 flex items-center justify-center gap-2"
                    >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <CreditCard size={14} />}
                        {accessState.pricingCtaLabel || 'Upgrade Now'}
                    </button>
                ) : (
                    <div className="text-center text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl py-2.5 px-3">
                        Online checkout is currently unavailable. Redeem an access code below or contact support.
                    </div>
                )}

                <div className="space-y-3">
                    <button
                        type="button"
                        onClick={() => setShowCodeInput((prev) => !prev)}
                        className="w-full text-xs text-white/50 hover:text-white transition-colors flex items-center justify-center gap-1.5"
                    >
                        <KeyRound size={13} />
                        {showCodeInput ? 'Hide access code form' : 'Have an access or license code?'}
                    </button>

                    {showCodeInput && (
                        <form onSubmit={handleRedeemCode} className="flex gap-2">
                            <input
                                type="text"
                                value={licenseCode}
                                onChange={(e) => setLicenseCode(e.target.value)}
                                placeholder="Enter access code"
                                className="flex-1 bg-white/[0.03] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none focus:border-accent-primary/40"
                            />
                            <button
                                type="submit"
                                disabled={busy || !licenseCode.trim()}
                                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white disabled:opacity-40"
                            >
                                Activate
                            </button>
                        </form>
                    )}
                </div>

                {statusMessage && (
                    <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl py-2 px-3 text-center">
                        {statusMessage}
                    </p>
                )}

                {error && (
                    <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl py-2 px-3 text-center">
                        {error}
                    </p>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/5">
                    <button
                        type="button"
                        onClick={() => void onRefreshAccess()}
                        disabled={busy}
                        className="py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-white/75 transition-colors flex items-center justify-center gap-1.5"
                    >
                        <RefreshCw size={13} />
                        Refresh Access
                    </button>
                    <button
                        type="button"
                        onClick={() => void onSignOut()}
                        disabled={busy}
                        className="py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-white/75 transition-colors flex items-center justify-center gap-1.5"
                    >
                        <LogOut size={13} />
                        Sign Out
                    </button>
                </div>
            </motion.div>
        </div>
    );
};

export default PaywallScreen;
