import React, { useState, useEffect } from 'react';
import { Cpu, Github, Heart, Mail, Shield, Star, User, Briefcase, Building2, AtSign, Edit2, Check, X, Loader2, LogOut, RefreshCw } from 'lucide-react';
import evinProfile from './icon.ico';
import { APP_VERSION } from '../lib/appVersion';
import type { AppAccessState, AuthState } from '../../shared/ipcTypes';
import { createRendererLogger } from '../lib/logger';
const log = createRendererLogger('AboutSection');

interface UserProfile {
    fullName: string;
    preferredName: string;
    email: string;
    currentRole: string;
    company: string;
    targetRole: string;
}

export const AboutSection: React.FC = () => {
    const [copied, setCopied] = useState(false);
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [editedProfile, setEditedProfile] = useState<UserProfile | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [authState, setAuthState] = useState<AuthState | null>(null);
    const [accessState, setAccessState] = useState<AppAccessState | null>(null);
    const [refreshingAccess, setRefreshingAccess] = useState(false);

    useEffect(() => {
        if (window.electronAPI?.getUserProfile) {
            window.electronAPI.getUserProfile().then((savedProfile) => {
                if (savedProfile) {
                    setProfile({
                        fullName: savedProfile.fullName || '',
                        preferredName: savedProfile.preferredName || '',
                        email: savedProfile.email || '',
                        currentRole: savedProfile.currentRole || '',
                        company: savedProfile.company || '',
                        targetRole: savedProfile.targetRole || ''
                    });
                }
            });
        }
        if (window.electronAPI?.getAuthState) {
            window.electronAPI.getAuthState().then(setAuthState).catch(() => undefined);
        }
        if (window.electronAPI?.getAccessState) {
            window.electronAPI.getAccessState().then(setAccessState).catch(() => undefined);
        }
    }, []);

    const handleRefreshAccess = async () => {
        if (!window.electronAPI?.refreshAccessState) return;
        setRefreshingAccess(true);
        try {
            const next = await window.electronAPI.refreshAccessState();
            setAccessState(next);
        } catch (err) {
            log.error('Failed to refresh account access:', err);
        } finally {
            setRefreshingAccess(false);
        }
    };

    const handleSignOut = async () => {
        if (!window.electronAPI?.authSignOut) return;
        try {
            await window.electronAPI.authSignOut();
        } catch (err) {
            log.error('Failed to sign out:', err);
        }
    };

    const openExternal = (url: string) => {
        if (window.electronAPI?.invoke) {
            window.electronAPI.invoke('open-external', url);
            return;
        }
        window.open(url, '_blank');
    };

    const handleCopyEmail = () => {
        navigator.clipboard.writeText('lazylabs.26@gmail.com');
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleEdit = () => {
        setEditedProfile(profile);
        setIsEditing(true);
        setSaveSuccess(false);
        setSaveError('');
    };

    const handleCancel = () => {
        setIsEditing(false);
        setEditedProfile(null);
        setSaveError('');
    };

    const handleSave = async () => {
        if (!editedProfile || !window.electronAPI?.saveUserProfile) return;

        setIsSaving(true);
        setSaveError('');
        try {
            const result = await window.electronAPI.saveUserProfile(editedProfile);
            if (result.success) {
                const savedProfile = result.profile || editedProfile;
                setProfile({
                    fullName: savedProfile.fullName || '',
                    preferredName: savedProfile.preferredName || '',
                    email: savedProfile.email || '',
                    currentRole: savedProfile.currentRole || '',
                    company: savedProfile.company || '',
                    targetRole: savedProfile.targetRole || ''
                });
                setIsEditing(false);
                setSaveSuccess(true);
                setTimeout(() => setSaveSuccess(false), 3000);
            } else {
                setSaveError(result.error || 'Failed to save profile.');
                log.error('Failed to save profile:', result.error);
            }
        } catch (error) {
            setSaveError('Failed to save profile.');
            log.error('Error saving profile:', error);
        } finally {
            setIsSaving(false);
        }
    };

    const updateField = (field: keyof UserProfile, value: string) => {
        if (!editedProfile) return;
        setEditedProfile({ ...editedProfile, [field]: value });
    };

    return (
        <div className="space-y-8 animated fadeIn pb-10 max-w-2xl mx-auto">
            <div className="flex flex-col items-center transition-all duration-700 pt-4">
                <div className="w-20 h-20 mb-6 group cursor-default flex items-center justify-center">
                    <img
                        src={evinProfile}
                        alt="Ghost Writer Logo"
                        className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-110 group-hover:rotate-6 drop-shadow-[0_0_15px_rgba(255,255,255,0.15)]"
                    />
                </div>
                <h1 className="text-2xl font-bold text-text-primary tracking-tight mb-2">{`Ghost Writer v${APP_VERSION}`}</h1>
                <div className="flex items-center gap-2 mb-6">
                    <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-black text-[9px] font-black uppercase tracking-[0.2em] shadow-[0_0_20px_rgba(255,255,255,0.3)]">
                        <div className="w-1.5 h-1.5 rounded-full bg-black animate-pulse" />
                        Desktop Beta
                    </span>
                    <span className="px-3 py-1 rounded-full bg-white/5 text-text-tertiary text-[9px] font-bold border border-white/5 uppercase tracking-widest">
                        {`v${APP_VERSION} Windows Private Beta`}
                    </span>
                </div>
                <p className="text-center text-text-secondary text-sm leading-relaxed max-w-md">
                    Desktop assistance for interview and meeting workflows, with optional local-first operation and configurable cloud providers.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white/[0.03] backdrop-blur-3xl border border-white/5 rounded-2xl p-6 hover:bg-white/5 hover:border-white/10 transition-all duration-500 group">
                    <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-text-tertiary mb-4 border border-white/5 shadow-sm group-hover:text-text-primary group-hover:bg-white/10 transition-all">
                        <Shield size={20} />
                    </div>
                    <h3 className="text-xs font-black text-text-primary uppercase tracking-widest mb-2">Privacy Controls</h3>
                    <p className="text-[11px] text-text-tertiary leading-relaxed font-medium">
                        Credentials use OS secure storage when available. Cloud providers are only used when you configure them and choose to send requests.
                    </p>
                </div>

                <div className="bg-white/[0.03] backdrop-blur-3xl border border-white/5 rounded-2xl p-6 hover:bg-white/5 hover:border-white/10 transition-all duration-500 group">
                    <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center text-text-tertiary mb-4 border border-white/5 shadow-sm group-hover:text-text-primary group-hover:bg-white/10 transition-all">
                        <Cpu size={20} />
                    </div>
                    <h3 className="text-xs font-black text-text-primary uppercase tracking-widest mb-2">Runtime Flexibility</h3>
                    <p className="text-[11px] text-text-tertiary leading-relaxed font-medium">
                        Route work between local runtimes and cloud models, depending on your machine, provider configuration, and latency needs.
                    </p>
                </div>
            </div>

            {authState?.authenticated && (
                <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl border border-border-subtle rounded-2xl p-5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-text-primary uppercase tracking-wider">Account &amp; Access</span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                                {accessState?.planStatus || 'free'}
                            </span>
                        </div>
                        <p className="text-xs text-text-secondary truncate mt-1">
                            {authState.email || 'Signed in'}
                        </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={handleRefreshAccess}
                            disabled={refreshingAccess}
                            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-text-primary transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <RefreshCw size={12} className={refreshingAccess ? 'animate-spin' : ''} />
                            Refresh
                        </button>
                        <button
                            type="button"
                            onClick={handleSignOut}
                            className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-xs text-red-300 transition-colors flex items-center gap-1.5"
                        >
                            <LogOut size={12} />
                            Sign Out
                        </button>
                    </div>
                </div>
            )}

            {profile && (profile.fullName || profile.email) && (
                <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl border border-border-subtle rounded-2xl overflow-hidden shadow-xl animated slideInUp">
                    <div className="p-6 border-b border-border-subtle bg-white/[0.02]">
                        <div className="flex items-center justify-between mb-6">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-[var(--accent-primary)]/10 flex items-center justify-center text-[var(--accent-primary)] border border-[var(--accent-primary)]/20 shadow-[0_0_20px_rgba(56,189,248,0.15)]">
                                    <User size={24} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-text-primary">User Profile</h3>
                                    <p className="text-[10px] text-text-tertiary uppercase tracking-widest font-medium">Onboarding Details</p>
                                </div>
                            </div>
                            
                            <div className="flex items-center gap-2">
                                {saveSuccess && !isEditing && (
                                    <span className="text-[10px] font-bold text-emerald-400 animated fadeInRight mr-2 uppercase tracking-widest">Saved!</span>
                                )}
                                {isEditing ? (
                                    <div className="flex items-center gap-1">
                                        <button
                                            onClick={handleSave}
                                            disabled={isSaving}
                                            className="p-2 rounded-xl bg-accent-primary/10 text-accent-primary hover:bg-accent-primary/20 transition-all disabled:opacity-50"
                                            title="Save Changes"
                                        >
                                            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                                        </button>
                                        <button
                                            onClick={handleCancel}
                                            disabled={isSaving}
                                            className="p-2 rounded-xl bg-white/5 text-text-secondary hover:bg-white/10 transition-all disabled:opacity-50"
                                            title="Cancel"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        onClick={handleEdit}
                                        className="p-2 rounded-xl bg-white/5 text-text-tertiary hover:text-text-primary hover:bg-white/10 transition-all group"
                                        title="Edit Profile"
                                    >
                                        <Edit2 size={16} className="group-hover:scale-110 transition-transform" />
                                    </button>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-8">
                            <div className="space-y-1.5">
                                <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block px-1">Full Name</span>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editedProfile?.fullName}
                                        onChange={(e) => updateField('fullName', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Full Name"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.fullName || 'Not set'}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block px-1">Preferred Name</span>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editedProfile?.preferredName}
                                        onChange={(e) => updateField('preferredName', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Preferred Name"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.preferredName || 'Not set'}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 px-1">
                                    <AtSign size={12} className="text-text-tertiary" />
                                    <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block">Email Address</span>
                                </div>
                                {isEditing ? (
                                    <input
                                        type="email"
                                        value={editedProfile?.email}
                                        onChange={(e) => updateField('email', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Email Address"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.email || 'Not set'}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 px-1">
                                    <Briefcase size={12} className="text-text-tertiary" />
                                    <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block">Current Role</span>
                                </div>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editedProfile?.currentRole}
                                        onChange={(e) => updateField('currentRole', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Current Role"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.currentRole || 'Not set'}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 px-1">
                                    <Building2 size={12} className="text-text-tertiary" />
                                    <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block">Company</span>
                                </div>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editedProfile?.company}
                                        onChange={(e) => updateField('company', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Company"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.company || 'Not set'}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-2 px-1">
                                    <Star size={12} className="text-text-tertiary" />
                                    <span className="text-[10px] font-black text-text-tertiary uppercase tracking-[0.2em] block">Target Role</span>
                                </div>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={editedProfile?.targetRole}
                                        onChange={(e) => updateField('targetRole', e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-text-primary focus:outline-none focus:border-accent-primary/50 transition-colors"
                                        placeholder="Target Role"
                                    />
                                ) : (
                                    <p className="text-sm font-medium text-text-primary px-1">{profile.targetRole || 'Not set'}</p>
                                )}
                            </div>
                        </div>
                        {saveError && (
                            <p className="mt-4 text-xs text-red-400 font-medium">{saveError}</p>
                        )}
                    </div>
                </div>
            )}

            <div className="bg-[var(--bg-card-alpha)] backdrop-blur-xl border border-border-subtle rounded-2xl overflow-hidden shadow-sm">
                <div className="p-6 border-b border-border-subtle">
                    <div className="flex items-start gap-5">
                        <div className="w-14 h-14 rounded-full bg-[var(--bg-glass)] backdrop-blur-md border border-border-subtle flex items-center justify-center overflow-hidden shrink-0 shadow-xl">
                            <img src={evinProfile} alt="Ghost Writer Core" className="w-full h-full object-cover" />
                        </div>
                        <div className="flex-1">
                            <div className="flex items-center justify-between mb-2">
                                <div>
                                    <h4 className="text-sm font-bold text-text-primary">Ghost Writer Core</h4>
                                    <p className="text-[10px] text-text-tertiary">LaZy Labs</p>
                                </div>
                                <button
                                    onClick={() => openExternal('https://github.com/lazylabsai/Ghost_Writer')}
                                    className="text-text-tertiary hover:text-text-primary transition-colors"
                                >
                                    <Github size={16} />
                                </button>
                            </div>
                            <p className="text-xs text-text-secondary leading-relaxed">
                                Maintained by LaZy Labs. Ghost Writer is a desktop beta focused on responsive interview and meeting assistance for individual users.
                            </p>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-border-subtle">
                    <button
                        onClick={() => openExternal('https://github.com/lazylabsai/Ghost_Writer')}
                        className="p-4 flex flex-col items-center justify-center gap-2 hover:bg-accent-primary/5 transition-colors group"
                    >
                        <Star size={16} className="text-yellow-500 group-hover:fill-current" />
                        <span className="text-[10px] font-bold uppercase tracking-widest text-text-tertiary group-hover:text-text-primary">Repository</span>
                    </button>
                    <button
                        onClick={handleCopyEmail}
                        className="p-4 flex flex-col items-center justify-center gap-2 hover:bg-accent-primary/5 transition-all active:scale-95 group cursor-pointer"
                        title="Click to copy email"
                    >
                        <Mail size={16} className={`transition-colors duration-300 ${copied ? 'text-emerald-400' : 'text-text-primary'}`} />
                        <div className="flex flex-col items-center">
                            <span className="text-[10px] font-bold uppercase tracking-widest text-text-tertiary group-hover:text-text-primary transition-colors">
                                {copied ? 'Email Copied' : 'Support'}
                            </span>
                            <span className="text-[10px] text-text-primary font-medium">lazylabs.26@gmail.com</span>
                        </div>
                    </button>
                </div>
            </div>

            <div className="bg-white/5 backdrop-blur-3xl border border-white/5 rounded-2xl p-6 flex items-center justify-between shadow-2xl relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-r from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-700" />
                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center text-text-tertiary border border-white/10">
                        <Heart size={20} />
                    </div>
                    <div>
                        <h4 className="text-xs font-black text-text-primary uppercase tracking-widest">Launch Platforms</h4>
                        <p className="text-[10px] text-text-tertiary mt-1 max-w-[220px] font-medium">
                            This private beta supports Windows x64. Other platforms are deferred.
                        </p>
                    </div>
                </div>
            </div>

            <div className="flex flex-col items-center gap-4 pt-6 opacity-60">
                <div className="flex items-center gap-6">
                    <button className="text-[10px] font-bold uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors">Privacy Policy</button>
                    <button className="text-[10px] font-bold uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors">Terms of Service</button>
                    <button className="text-[10px] font-bold uppercase tracking-widest text-text-secondary hover:text-text-primary transition-colors">Legal</button>
                </div>
                <p className="text-[9px] font-medium tracking-tight text-text-tertiary">Copyright {new Date().getFullYear()} LaZy Labs. All rights reserved.</p>
            </div>
        </div>
    );
};
