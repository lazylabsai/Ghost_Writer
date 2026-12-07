import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Sparkles } from 'lucide-react';
import type { AuthState } from '../../shared/ipcTypes';
import AuthForm from './AuthForm';

interface AuthScreenProps {
    initialEmail?: string;
    initialFullName?: string;
    sessionError?: string;
    onAuthenticated: (authState?: AuthState) => void;
}

const AuthScreen: React.FC<AuthScreenProps> = ({
    initialEmail = '',
    initialFullName = '',
    sessionError = '',
    onAuthenticated,
}) => {
    return (
        <div className="fixed inset-0 z-[200] bg-[#020205] flex items-center justify-center p-6 font-sans overflow-y-auto">
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <div className="absolute top-[-15%] left-[-10%] w-[55%] h-[55%] bg-accent-primary/15 rounded-full blur-[150px]" />
                <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-purple-600/10 rounded-full blur-[150px]" />
            </div>

            <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="relative z-10 w-full max-w-md rounded-[2rem] bg-[#08080c]/90 border border-white/10 p-8 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.85)] backdrop-blur-2xl space-y-6"
            >
                <div className="text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-accent-primary/10 border border-accent-primary/20 flex items-center justify-center mx-auto">
                        <Sparkles className="w-5 h-5 text-accent-primary" />
                    </div>
                    <h1 className="text-2xl font-heading font-semibold tracking-tight text-white">
                        Sign in to Ghost Writer
                    </h1>
                    <p className="text-xs text-white/50 leading-relaxed">
                        Sign in or create an account to unlock your workspace and keep your access synced.
                    </p>
                </div>

                {sessionError && (
                    <div className="text-amber-300 text-xs text-center py-2.5 px-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                        {sessionError}
                    </div>
                )}

                <AuthForm
                    initialMode="signin"
                    initialEmail={initialEmail}
                    initialFullName={initialFullName}
                    onAuthenticated={onAuthenticated}
                />

                <div className="flex items-center justify-center gap-2 pt-2 text-[11px] text-white/40 border-t border-white/5">
                    <ShieldCheck size={14} className="text-emerald-400/70 shrink-0" />
                    <span>Audio &amp; transcripts remain local on your PC.</span>
                </div>
            </motion.div>
        </div>
    );
};

export default AuthScreen;
