'use client';

import React, { useEffect, useState } from 'react';
import {
  Building2,
  Plus,
  KeyRound,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  Edit3,
  Copy,
  Check,
  X,
  Lock,
  BookOpen,
  History,
  Eye,
  EyeOff,
  RefreshCw,
  Filter,
  Power,
  Mail,
  User as UserIcon,
  Shield,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ManagedClient {
  id: string;
  organizationName: string;
  contactName?: string;
  contactEmail?: string;
  username: string;
  allowedCourseIds: string[];
  isActive: boolean;
  notes?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
  assignedCourses: Array<{ id: string; title: string; code?: string }>;
  totalRecordings: number;
  totalVideoBytes: number;
}

export interface ManagedCourse {
  id: string;
  title: string;
  code?: string;
  assignmentCount: number;
  recordingCount: number;
  videoBytes: number;
  assignedClients: Array<{ id: string; organizationName: string; isActive: boolean }>;
  isDemoOnly: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: string;
  clientId?: string;
  action: string;
  details: string;
  ip?: string;
}

export interface ManagedAdmin {
  id: string;
  name: string;
  username: string;
  isActive: boolean;
  isCurrentUser: boolean;
  lastLoginAt?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

interface ProctorClientsModalProps {
  isOpen: boolean;
  initialTab?: ModalTab;
  onClose: () => void;
  onFilterByClient: (clientId: string) => void;
  onClientsChanged: () => void;
}

type ModalTab = 'CLIENTS' | 'ADMINS' | 'COURSES' | 'AUDIT';

function formatBytes(bytes: number) {
  if (!bytes) return '0 MB';
  if (bytes < 1024 * 100) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function generateStrongPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*?';
  const all = upper + lower + digits + symbols;
  const arr = new Uint32Array(12);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 10000);
  }
  const chars = [
    upper[arr[0] % upper.length],
    lower[arr[1] % lower.length],
    digits[arr[2] % digits.length],
    symbols[arr[3] % symbols.length],
  ];
  for (let i = 4; i < 12; i++) {
    chars.push(all[arr[i] % all.length]);
  }
  return chars.sort((a, b) => (a.charCodeAt(0) ^ b.charCodeAt(0)) - 64).join('');
}

export default function ProctorClientsModal({
  isOpen,
  initialTab,
  onClose,
  onFilterByClient,
  onClientsChanged,
}: ProctorClientsModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('CLIENTS');
  const [clients, setClients] = useState<ManagedClient[]>([]);
  const [admins, setAdmins] = useState<ManagedAdmin[]>([]);
  const [courses, setCourses] = useState<ManagedCourse[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Admin management state (DB-backed proctorAdmins)
  const [showCreateAdminForm, setShowCreateAdminForm] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminResetTarget, setAdminResetTarget] = useState<ManagedAdmin | null>(null);
  const [adminResetPassword, setAdminResetPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Shareable credentials receipt (kept strictly in-memory right after admin sets/resets password)
  const [issuedCredentials, setIssuedCredentials] = useState<{
    organizationName: string;
    username: string;
    password: string;
    courseTitles: string[];
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Inline edit state
  const [editingClient, setEditingClient] = useState<ManagedClient | null>(null);
  const [editOrgName, setEditOrgName] = useState('');
  const [editContactName, setEditContactName] = useState('');
  const [editContactEmail, setEditContactEmail] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editCourseIds, setEditCourseIds] = useState<string[]>([]);

  // Reset password state
  const [resetTarget, setResetTarget] = useState<ManagedClient | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const loadClientsData = async () => {
    setLoading(true);
    setError('');
    try {
      const [clientsRes, adminsRes] = await Promise.all([
        fetch('/compiler/api/proctoring/clients', { cache: 'no-store' }),
        fetch('/compiler/api/proctoring/admins', { cache: 'no-store' }),
      ]);
      const data = await clientsRes.json().catch(() => ({}));
      if (!clientsRes.ok) {
        throw new Error(data.error || `Failed to load clients (${clientsRes.status})`);
      }
      const adminsData = await adminsRes.json().catch(() => ({}));
      setClients(data.clients || []);
      setAdmins(Array.isArray(adminsData.admins) ? adminsData.admins : []);
      setCourses(data.courses || []);
      setAuditLogs(data.auditLogs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load client accounts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      }
      loadClientsData();
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const toggleCourseSelection = (courseId: string, list: string[], setter: (next: string[]) => void) => {
    setter(list.includes(courseId) ? list.filter((id) => id !== courseId) : [...list, courseId]);
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/compiler/api/proctoring/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: orgName,
          contactName,
          contactEmail,
          username,
          password,
          allowedCourseIds: selectedCourseIds,
          notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create client account');
      }

      const assignedTitles = courses
        .filter((c) => selectedCourseIds.includes(c.id))
        .map((c) => c.title);

      setIssuedCredentials({
        organizationName: orgName.trim(),
        username: data.client?.username || username.trim().toLowerCase(),
        password,
        courseTitles: assignedTitles,
      });

      setOrgName('');
      setContactName('');
      setContactEmail('');
      setUsername('');
      setPassword('');
      setSelectedCourseIds([]);
      setNotes('');
      setShowCreateForm(false);
      setNotice(`Created read-only portal account for "${data.client?.organizationName}".`);
      await loadClientsData();
      onClientsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (client: ManagedClient) => {
    setResetTarget(null);
    setEditingClient(client);
    setEditOrgName(client.organizationName);
    setEditContactName(client.contactName || '');
    setEditContactEmail(client.contactEmail || '');
    setEditNotes(client.notes || '');
    setEditCourseIds(client.allowedCourseIds || []);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/compiler/api/proctoring/clients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingClient.id,
          organizationName: editOrgName,
          contactName: editContactName,
          contactEmail: editContactEmail,
          notes: editNotes,
          allowedCourseIds: editCourseIds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setNotice(`Updated access settings for "${editOrgName}". Changes apply immediately.`);
      setEditingClient(null);
      await loadClientsData();
      onClientsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update client');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (client: ManagedClient) => {
    setError('');
    setNotice('');
    try {
      const res = await fetch('/compiler/api/proctoring/clients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: client.id, isActive: !client.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Status update failed');
      setNotice(
        !client.isActive
          ? `Reactivated login for "${client.organizationName}".`
          : `Suspended "${client.organizationName}" — any open session is immediately revoked.`
      );
      await loadClientsData();
      onClientsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/compiler/api/proctoring/clients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: resetTarget.id, newPassword: resetPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Password reset failed');

      setIssuedCredentials({
        organizationName: resetTarget.organizationName,
        username: resetTarget.username,
        password: resetPassword,
        courseTitles: resetTarget.assignedCourses.map((c) => c.title),
      });
      setNotice(`Password reset for "${resetTarget.organizationName}". Previous login sessions revoked.`);
      setResetTarget(null);
      setResetPassword('');
      await loadClientsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteClient = async (client: ManagedClient) => {
    if (
      !window.confirm(
        `Delete login account for "${client.organizationName}" (${client.username})?\nCourse data and videos remain safe; only their portal login is removed.`
      )
    ) {
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/compiler/api/proctoring/clients?id=${encodeURIComponent(client.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setNotice(`Deleted client account "${client.organizationName}".`);
      await loadClientsData();
      onClientsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete client');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/compiler/api/proctoring/admins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: adminName,
          username: adminUsername,
          password: adminPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to create proctor admin');

      setIssuedCredentials({
        organizationName: `${data.admin?.name || adminName.trim()} (Proctor Admin)`,
        username: data.admin?.username || adminUsername.trim().toLowerCase(),
        password: adminPassword,
        courseTitles: ['All Courses (Master Admin Access)'],
      });

      setAdminName('');
      setAdminUsername('');
      setAdminPassword('');
      setShowCreateAdminForm(false);
      setNotice(`Created Proctor Admin "${data.admin?.name}" in database.`);
      await loadClientsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create proctor admin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAdminActive = async (admin: ManagedAdmin) => {
    setError('');
    setNotice('');
    try {
      const res = await fetch('/compiler/api/proctoring/admins', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: admin.id, isActive: !admin.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Status update failed');
      setNotice(
        !admin.isActive
          ? `Reactivated Proctor Admin "${admin.name}".`
          : `Suspended Proctor Admin "${admin.name}".`
      );
      await loadClientsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update admin status');
    }
  };

  const handleResetAdminPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminResetTarget) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/compiler/api/proctoring/admins', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: adminResetTarget.id, newPassword: adminResetPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Password update failed');

      setIssuedCredentials({
        organizationName: `${adminResetTarget.name} (Proctor Admin)`,
        username: adminResetTarget.username,
        password: adminResetPassword,
        courseTitles: ['All Courses (Master Admin Access)'],
      });
      setNotice(
        adminResetTarget.isCurrentUser
          ? `Your Master Admin password was updated in DB. Your current session remains active.`
          : `Password updated for "${adminResetTarget.name}". Older sessions revoked.`
      );
      setAdminResetTarget(null);
      setAdminResetPassword('');
      await loadClientsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteAdmin = async (admin: ManagedAdmin) => {
    if (!window.confirm(`Delete Proctor Admin "${admin.name}" (${admin.username})?`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/compiler/api/proctoring/admins?id=${encodeURIComponent(admin.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setNotice(`Removed Proctor Admin "${admin.name}".`);
      await loadClientsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete admin');
    }
  };

  const copyCredentialsText = async () => {
    if (!issuedCredentials) return;
    const portalUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/compiler/proctoring/recordings`
        : 'https://learning.edutechcloud.com/compiler/proctoring/recordings';
    const text = [
      `EduTech Proctoring Portal Access (Read-Only)`,
      `Institution: ${issuedCredentials.organizationName}`,
      `Portal URL: ${portalUrl}`,
      `Username: ${issuedCredentials.username}`,
      `Password: ${issuedCredentials.password}`,
      `Assigned Courses: ${issuedCredentials.courseTitles.join(', ')}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Building2 size={19} />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold text-slate-900">
                College &amp; Client Access Manager
              </h2>
              <p className="text-[13px] text-slate-500">
                Create isolated Read-Only logins per college, control course visibility, and monitor audit logs.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadClientsData}
              className="border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs gap-1.5 cursor-pointer"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              Refresh
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
              aria-label="Close modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('CLIENTS')}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'CLIENTS'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Building2 size={14} />
              Colleges &amp; Logins ({clients.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ADMINS')}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'ADMINS'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Shield size={14} />
              Proctor Admins ({admins.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('COURSES')}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'COURSES'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <BookOpen size={14} />
              Course Privacy Map ({courses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('AUDIT')}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'AUDIT'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <History size={14} />
              Security Audit Log ({auditLogs.length})
            </button>
          </div>

          {activeTab === 'CLIENTS' && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setShowCreateForm((v) => !v);
                setEditingClient(null);
                setResetTarget(null);
              }}
              className="mb-2 bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium gap-1.5 cursor-pointer"
            >
              <Plus size={14} />
              {showCreateForm ? 'Close Form' : 'Add College / Client'}
            </Button>
          )}
          {activeTab === 'ADMINS' && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setShowCreateAdminForm((v) => !v);
                setAdminResetTarget(null);
              }}
              className="mb-2 bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium gap-1.5 cursor-pointer"
            >
              <Plus size={14} />
              {showCreateAdminForm ? 'Close Form' : 'Add Proctor Admin'}
            </Button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 bg-slate-50/50">
          {error && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <ShieldAlert size={14} className="shrink-0" />
                <span>{error}</span>
              </div>
              <button type="button" onClick={() => setError('')} className="cursor-pointer">
                <X size={13} />
              </button>
            </div>
          )}

          {notice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <ShieldCheck size={14} className="shrink-0 text-emerald-600" />
                <span>{notice}</span>
              </div>
              <button type="button" onClick={() => setNotice('')} className="cursor-pointer">
                <X size={13} />
              </button>
            </div>
          )}

          {/* Newly Issued Credentials Card */}
          {issuedCredentials && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                  <KeyRound size={15} className="text-slate-700" />
                  Share Credentials with {issuedCredentials.organizationName} (Shown Once Only)
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={copyCredentialsText}
                    className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white text-[12px] gap-1.5 cursor-pointer"
                  >
                    {copiedCreds ? <Check size={12} /> : <Copy size={12} />}
                    {copiedCreds ? 'Copied' : 'Copy Details'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setIssuedCredentials(null)}
                    className="text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[13px] bg-white border border-slate-200 rounded-lg p-3 font-mono">
                <div>
                  <span className="text-[12px] font-sans text-slate-500 block">Username</span>
                  <strong className="text-slate-900">{issuedCredentials.username}</strong>
                </div>
                <div>
                  <span className="text-[12px] font-sans text-slate-500 block">Password</span>
                  <strong className="text-slate-900">{issuedCredentials.password}</strong>
                </div>
                <div>
                  <span className="text-[12px] font-sans text-slate-500 block">Permissions</span>
                  <strong className="text-emerald-700 font-sans">Read-Only (Scoped Courses)</strong>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: COLLEGES & CLIENTS */}
          {activeTab === 'CLIENTS' && (
            <div className="space-y-4">
              {/* Create Client Form */}
              {showCreateForm && (
                <form
                  onSubmit={handleCreateClient}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <h3 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
                      <Plus size={16} className="text-slate-700" />
                      Create New College / Client Login
                    </h3>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[12px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                      <Lock size={12} />
                      Strictly Read-Only Access
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 mb-1">
                        College / University Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder="e.g. XYZ Engineering College (Testing)"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 mb-1">
                        Portal Username <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="e.g. xyz_college_proctor"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 mb-1">
                        Contact Person
                      </label>
                      <input
                        type="text"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="e.g. Dr. Kumar (HOD CSE)"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 mb-1">
                        Contact Email
                      </label>
                      <input
                        type="email"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="e.g. proctor@college.edu"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[13px] font-medium text-slate-700">
                          Password (min 8 chars) <span className="text-rose-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setPassword(generateStrongPassword());
                            setShowPassword(true);
                          }}
                          className="text-[12px] font-medium text-slate-800 hover:underline cursor-pointer"
                        >
                          Generate Strong
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Letters + numbers/symbols"
                          className="w-full pl-3 pr-9 py-2 text-[13px] bg-white border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[13px] font-medium text-slate-700 mb-1">
                        Internal Admin Notes
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="e.g. UAT pilot batch / expiry details"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                  </div>

                  {/* Assign Courses */}
                  <div>
                    <label className="block text-[13px] font-medium text-slate-700 mb-1">
                      Assign Visible Courses ({selectedCourseIds.length} selected){' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <p className="text-[12px] text-slate-500 mb-2">
                      Only checked courses will be visible to this college. Unchecked courses remain completely hidden.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                      {courses.map((crs) => {
                        const checked = selectedCourseIds.includes(crs.id);
                        return (
                          <label
                            key={crs.id}
                            className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-[13px] cursor-pointer transition-colors ${
                              checked
                                ? 'bg-slate-100 border-slate-400 text-slate-900'
                                : 'bg-white border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleCourseSelection(crs.id, selectedCourseIds, setSelectedCourseIds)
                              }
                              className="mt-1 accent-slate-900 cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium truncate">{crs.title}</div>
                              <div className="text-[12px] text-slate-500">
                                {crs.assignmentCount} assessments • {crs.recordingCount} recordings ({formatBytes(crs.videoBytes)})
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <span className="text-[12px] text-slate-500">
                      Passwords are hashed using salted <code className="font-mono">scrypt</code> — clients cannot delete videos or create other colleges.
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowCreateForm(false)}
                        className="text-[13px] cursor-pointer"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={submitting || selectedCourseIds.length === 0}
                        className="bg-slate-900 hover:bg-slate-800 text-white text-[13px] cursor-pointer"
                      >
                        {submitting ? 'Creating...' : 'Create Client Account'}
                      </Button>
                    </div>
                  </div>
                </form>
              )}

              {/* Registered Clients List */}
              {clients.length === 0 && !loading ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                  <Building2 size={34} className="mx-auto text-slate-400" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">No College / Client Accounts Yet</h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Click &quot;Add College / Client&quot; above to create an isolated read-only login for a university or UAT tester and assign only their course(s).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {clients.map((client) => {
                    const isEditing = editingClient?.id === client.id;
                    const isResetting = resetTarget?.id === client.id;
                    return (
                      <div
                        key={client.id}
                        className={`bg-white border rounded-xl p-4 shadow-xs space-y-3 ${
                          client.isActive ? 'border-slate-200' : 'border-rose-200 bg-rose-50/20'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-bold text-slate-900">
                                {client.organizationName}
                              </h4>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  client.isActive
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                              >
                                {client.isActive ? 'Active' : 'Suspended'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                Read-Only
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
                              <span className="font-mono font-semibold text-slate-900">
                                @{client.username}
                              </span>
                              {client.contactName && (
                                <span className="inline-flex items-center gap-1">
                                  <UserIcon size={12} className="text-slate-400" />
                                  {client.contactName}
                                </span>
                              )}
                              {client.contactEmail && (
                                <span className="inline-flex items-center gap-1">
                                  <Mail size={12} className="text-slate-400" />
                                  {client.contactEmail}
                                </span>
                              )}
                              <span>
                                {client.totalRecordings} sessions ({formatBytes(client.totalVideoBytes)})
                              </span>
                              <span className="text-[12px] text-slate-500">
                                {client.lastLoginAt
                                  ? `Last login: ${new Date(client.lastLoginAt).toLocaleString()}`
                                  : 'Never logged in'}
                              </span>
                            </div>

                            {client.notes && (
                              <p className="text-[12px] text-slate-500 italic">{client.notes}</p>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[12px] font-medium text-slate-500">
                                Assigned Courses:
                              </span>
                              {client.assignedCourses.length === 0 ? (
                                <span className="text-[12px] text-rose-600">None assigned</span>
                              ) : (
                                client.assignedCourses.map((crs) => (
                                  <span
                                    key={crs.id}
                                    className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[12px] font-medium"
                                  >
                                    {crs.title}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                onFilterByClient(client.id);
                                onClose();
                              }}
                              className="h-8 px-2.5 text-[12px] border-slate-900 bg-slate-900 text-white hover:bg-slate-800 gap-1 cursor-pointer"
                            >
                              <Filter size={12} />
                              View Videos
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => (isEditing ? setEditingClient(null) : startEditing(client))}
                              className="h-7 px-2.5 text-[11px] border-slate-300 text-slate-700 hover:bg-slate-100 gap-1 cursor-pointer"
                            >
                              <Edit3 size={11} />
                              Edit / Courses
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingClient(null);
                                if (isResetting) {
                                  setResetTarget(null);
                                } else {
                                  setResetTarget(client);
                                  setResetPassword(generateStrongPassword());
                                }
                              }}
                              className="h-7 px-2.5 text-[11px] border-slate-300 text-slate-700 hover:bg-slate-100 gap-1 cursor-pointer"
                            >
                              <KeyRound size={11} />
                              Reset Password
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleActive(client)}
                              className={`h-7 px-2.5 text-[11px] gap-1 cursor-pointer ${
                                client.isActive
                                  ? 'border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100'
                                  : 'border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                              }`}
                            >
                              <Power size={11} />
                              {client.isActive ? 'Suspend' : 'Activate'}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleDeleteClient(client)}
                              className="h-7 px-2 text-[11px] border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete client login"
                            >
                              <Trash2 size={12} />
                            </Button>
                          </div>
                        </div>

                        {/* Inline Edit Courses & Info Form */}
                        {isEditing && (
                          <form
                            onSubmit={handleSaveEdit}
                            className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Organization Name
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={editOrgName}
                                  onChange={(e) => setEditOrgName(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Contact Name
                                </label>
                                <input
                                  type="text"
                                  value={editContactName}
                                  onChange={(e) => setEditContactName(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Contact Email
                                </label>
                                <input
                                  type="email"
                                  value={editContactEmail}
                                  onChange={(e) => setEditContactEmail(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Notes
                                </label>
                                <input
                                  type="text"
                                  value={editNotes}
                                  onChange={(e) => setEditNotes(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                Assigned Courses ({editCourseIds.length})
                              </label>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                                {courses.map((crs) => {
                                  const checked = editCourseIds.includes(crs.id);
                                  return (
                                    <label
                                      key={crs.id}
                                      className={`flex items-center gap-2 p-2 rounded-lg border text-[13px] cursor-pointer ${
                                        checked
                                          ? 'bg-slate-100 border-slate-400 text-slate-900'
                                          : 'bg-white border-slate-200'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          toggleCourseSelection(crs.id, editCourseIds, setEditCourseIds)
                                        }
                                        className="accent-slate-900 cursor-pointer"
                                      />
                                      <span className="truncate font-medium">{crs.title}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingClient(null)}
                                className="h-8 text-[12px] cursor-pointer"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                size="sm"
                                disabled={submitting || editCourseIds.length === 0}
                                className="h-8 bg-slate-900 hover:bg-slate-800 text-white text-[12px] cursor-pointer"
                              >
                                Save Changes
                              </Button>
                            </div>
                          </form>
                        )}

                        {/* Inline Reset Password Form */}
                        {isResetting && (
                          <form
                            onSubmit={handleResetPasswordSubmit}
                            className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center justify-between gap-2.5"
                          >
                            <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                              <KeyRound size={14} className="text-amber-700 shrink-0" />
                              <input
                                type="text"
                                required
                                minLength={8}
                                value={resetPassword}
                                onChange={(e) => setResetPassword(e.target.value)}
                                placeholder="New password (min 8 chars)"
                                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-lg font-mono"
                              />
                              <button
                                type="button"
                                onClick={() => setResetPassword(generateStrongPassword())}
                                className="text-[12px] font-medium text-slate-800 hover:underline cursor-pointer whitespace-nowrap"
                              >
                                Regenerate
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setResetTarget(null)}
                                className="h-7 text-xs cursor-pointer"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                size="sm"
                                disabled={submitting}
                                className="h-7 bg-amber-600 hover:bg-amber-700 text-white text-xs cursor-pointer"
                              >
                                Update Password
                              </Button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: MASTER PROCTOR ADMINS (DB-BACKED) */}
          {activeTab === 'ADMINS' && (
            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-[13px] text-slate-700">
                <strong>Database-Backed Admin Credentials:</strong> Master &amp; team proctoring admins are stored securely in <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">data/local_db.json</code> with salted scrypt hashes. You can update your own password or create separate logins for staff managing recordings and college clients.
              </div>

              {showCreateAdminForm && (
                <form
                  onSubmit={handleCreateAdmin}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <h3 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
                    <Shield size={16} className="text-slate-700" />
                    Create Proctor Admin Account
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 mb-1">
                        Display Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="e.g., Examination Controller"
                        className="w-full px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 mb-1">
                        Login Username <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(e.target.value)}
                        placeholder="e.g., exam_admin"
                        className="w-full px-3 py-2 text-[13px] font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-slate-700 mb-1">
                        Password (min 8 chars) <span className="text-rose-500">*</span>
                      </label>
                      <div className="flex gap-1.5">
                        <div className="relative flex-1">
                          <input
                            type={showAdminPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="Strong password"
                            className="w-full pl-3 pr-8 py-2 text-[13px] font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAdminPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showAdminPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setAdminPassword(generateStrongPassword());
                            setShowAdminPassword(true);
                          }}
                          className="h-[38px] text-[12px] px-3 border-slate-200 cursor-pointer shrink-0"
                        >
                          Generate
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowCreateAdminForm(false)}
                      className="text-[13px] cursor-pointer"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={submitting}
                      className="bg-slate-900 hover:bg-slate-800 text-white text-[13px] cursor-pointer"
                    >
                      {submitting ? 'Creating...' : 'Create Proctor Admin'}
                    </Button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                {admins.map((admin) => {
                  const isResetting = adminResetTarget?.id === admin.id;
                  return (
                    <div
                      key={admin.id}
                      className={`bg-white border rounded-xl p-4 shadow-xs space-y-3 ${
                        admin.isActive ? 'border-slate-200' : 'border-rose-200 bg-rose-50/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{admin.name}</span>
                            {admin.isCurrentUser && (
                              <span className="px-2 py-0.5 rounded-md text-[12px] font-medium bg-slate-100 text-slate-800 border border-slate-200">
                                Current Session
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                admin.isActive
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {admin.isActive ? 'Active Admin' : 'Suspended'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <KeyRound size={11} className="text-slate-400" />
                              {admin.username}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              Last login: {admin.lastLoginAt ? new Date(admin.lastLoginAt).toLocaleString() : 'Never'}
                            </span>
                            {admin.createdBy && (
                              <span className="text-[11px] text-slate-400">Source: {admin.createdBy}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAdminResetTarget(admin);
                              setAdminResetPassword('');
                            }}
                            className="h-7 px-2.5 text-[11px] gap-1 border-slate-300 text-slate-700 cursor-pointer"
                          >
                            <KeyRound size={11} />
                            {admin.isCurrentUser ? 'Change My Password' : 'Reset Password'}
                          </Button>

                          {!admin.isCurrentUser && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleToggleAdminActive(admin)}
                                className={`h-7 px-2.5 text-[11px] gap-1 cursor-pointer ${
                                  admin.isActive
                                    ? 'border-amber-300 text-amber-700 hover:bg-amber-50'
                                    : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                <Power size={11} />
                                {admin.isActive ? 'Suspend' : 'Activate'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleDeleteAdmin(admin)}
                                className="h-7 px-2 text-[11px] border-rose-300 text-rose-700 hover:bg-rose-50 cursor-pointer"
                                title="Delete admin"
                              >
                                <Trash2 size={11} />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {isResetting && (
                        <form
                          onSubmit={handleResetAdminPasswordSubmit}
                          className="border-t border-slate-200 pt-3 flex flex-wrap items-center justify-between gap-2 bg-amber-50/50 -mx-4 px-4 -mb-4 pb-4 rounded-b-xl"
                        >
                          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                            <span className="text-xs font-semibold text-slate-800">New password:</span>
                            <input
                              type="text"
                              required
                              minLength={8}
                              value={adminResetPassword}
                              onChange={(e) => setAdminResetPassword(e.target.value)}
                              placeholder="Min 8 chars (e.g. mix letters + digits)"
                              className="flex-1 min-w-[180px] px-2.5 py-1 text-xs font-mono bg-white border border-slate-300 rounded-md"
                            />
                            <button
                              type="button"
                              onClick={() => setAdminResetPassword(generateStrongPassword())}
                              className="text-[12px] font-medium text-slate-800 hover:underline cursor-pointer"
                            >
                              Regenerate
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setAdminResetTarget(null)}
                              className="h-7 text-xs cursor-pointer"
                            >
                              Cancel
                            </Button>
                            <Button
                              type="submit"
                              size="sm"
                              disabled={submitting}
                              className="h-7 bg-amber-600 hover:bg-amber-700 text-white text-xs cursor-pointer"
                            >
                              Update Password
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: COURSE PRIVACY MAP */}
          {activeTab === 'COURSES' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900">Course Ownership &amp; Demo Isolation Status</span>
                <span className="text-slate-500">
                  Courses marked &quot;Private / Demo Only&quot; are NEVER visible to any college login.
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4 font-semibold">Course</th>
                      <th className="py-2.5 px-4 font-semibold">Assessments</th>
                      <th className="py-2.5 px-4 font-semibold">Recordings</th>
                      <th className="py-2.5 px-4 font-semibold">Shared With Client(s)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {courses.map((crs) => (
                      <tr key={crs.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{crs.title}</div>
                          <div className="text-[10px] font-mono text-slate-500">{crs.id}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{crs.assignmentCount}</td>
                        <td className="py-2.5 px-4 text-slate-700">
                          {crs.recordingCount} ({formatBytes(crs.videoBytes)})
                        </td>
                        <td className="py-2.5 px-4">
                          {crs.isDemoOnly ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                              <Lock size={10} />
                              Private / Demo Only (Not Shared)
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {crs.assignedClients.map((ac) => (
                                <span
                                  key={ac.id}
                                  className={`px-2.5 py-0.5 rounded-md text-[12px] font-medium border ${
                                    ac.isActive
                                      ? 'bg-slate-100 text-slate-800 border-slate-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {ac.organizationName}
                                  {!ac.isActive ? ' (Suspended)' : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: SECURITY AUDIT LOG */}
          {activeTab === 'AUDIT' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900">Recent Security &amp; Access Audit Log (OWASP A09)</span>
                <span className="text-slate-500">Latest {auditLogs.length} events</span>
              </div>
              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No audit events recorded yet.</div>
              ) : (
                <div className="overflow-x-auto max-h-[420px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3 font-semibold">Time</th>
                        <th className="py-2.5 px-3 font-semibold">Actor</th>
                        <th className="py-2.5 px-3 font-semibold">Action</th>
                        <th className="py-2.5 px-3 font-semibold">Details</th>
                        <th className="py-2.5 px-3 font-semibold">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {auditLogs.map((log) => {
                        const isDanger =
                          log.action === 'LOGIN_FAILED' ||
                          log.action === 'UNAUTHORIZED_ACCESS' ||
                          log.action === 'VIDEOS_DELETED' ||
                          log.action === 'ASSIGNMENT_DELETED' ||
                          log.action === 'CLIENT_DELETED' ||
                          log.action === 'ADMIN_DELETED';
                        return (
                          <tr key={log.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 whitespace-nowrap text-[11px] text-slate-500">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                              {log.actor}
                            </td>
                            <td className="py-2 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                                  isDanger
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {log.action}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-700">{log.details}</td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                              {log.ip || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
