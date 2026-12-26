import React, { useState } from 'react';
import { Check, KeyRound, Pencil, Plus, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { STAFF_ROLE_LABELS } from '../shared/ispRules';
import type { Branch, User, UserRole } from '../shared/types';

interface UsersAccessViewProps {
  activeUser: User;
  branches: Branch[];
  users: User[];
  pendingUsers: User[];
  effectiveRole: UserRole;
  effectiveBranchId: number | null;
  onRefresh: () => Promise<void>;
}

export const UsersAccessView: React.FC<UsersAccessViewProps> = ({
  activeUser,
  branches,
  users,
  pendingUsers,
  effectiveRole,
  effectiveBranchId,
  onRefresh,
}) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>(
    effectiveRole === 'super-admin' ? 'branch-manager' : 'sales-staff'
  );
  const [branchId, setBranchId] = useState<number>(
    effectiveBranchId ?? branches[0]?.id ?? 1
  );
  const [password, setPassword] = useState('');

  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editUser, setEditUser] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'sales-staff' as UserRole,
    branchId: effectiveBranchId ?? branches[0]?.id ?? 1,
    password: '',
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          phone,
          role,
          branchId: role === 'super-admin' ? null : branchId,
          password,
        }),
      });
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setNotice(`Created ${res.user.role} portal account for ${res.user.email}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create portal user.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUserId) return;
    setNotice(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      await apiRequest(`/api/users/${resetUserId}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ password: resetPassword }),
      });
      setNotice('Portal password updated and hashed securely.');
      setResetUserId(null);
      setResetPassword('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (u: User) => {
    setNotice(null);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update user status.');
    }
  };

  const handleApprove = async (userId: number, approve: boolean) => {
    setNotice(null);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/users/${userId}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
      });
      setNotice(approve ? 'Customer approved.' : 'Customer rejected.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval action failed.');
    }
  };

  const openEditUser = (u: User) => {
    setEditingUserId(u.id);
    setResetUserId(null);
    setEditUser({
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role,
      branchId: u.branchId ?? effectiveBranchId ?? branches[0]?.id ?? 1,
      password: '',
    });
    setErrorMsg(null);
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId) return;
    setNotice(null);
    setErrorMsg(null);
    setBusy(true);
    try {
      await apiRequest(`/api/users/${editingUserId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editUser.name.trim(),
          email: editUser.email.trim().toLowerCase(),
          phone: editUser.phone.trim(),
          role: editUser.role,
          branchId: editUser.role === 'super-admin' ? null : editUser.branchId,
          password: editUser.password || undefined,
        }),
      });
      setEditingUserId(null);
      setNotice('User account updated.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = async (u: User) => {
    setNotice(null);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/users/${u.id}`, { method: 'DELETE' });
      setNotice(`Deleted user account ${u.email}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete user.');
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Create Portal User */}
      <form
        onSubmit={handleCreateUser}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-blue-700" />
            Create Authenticated Staff Portal Account
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {effectiveRole === 'super-admin'
              ? 'Super Admin can provision Super Admin, Branch Manager, Sales Staff, and NOC Technician accounts across any branch.'
              : 'Branch Managers can provision Sales Staff and NOC Technicians strictly within their own branch.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Work Email (e.g. ali.bgt@nexgentelecom.pk)"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+92 300 0000000"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
          />
          <select
            aria-label="Staff Role"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {effectiveRole === 'super-admin' && (
              <>
                <option value="super-admin">Super Admin (HQ)</option>
                <option value="branch-manager">Branch Manager</option>
              </>
            )}
            <option value="sales-staff">Sales Staff</option>
            <option value="technical-staff">NOC Engineer</option>
            <option value="maintenance-staff">Maintenance Staff</option>
          </select>

          {role !== 'super-admin' && (
            <select
              aria-label="Assigned Branch"
              value={branchId}
              disabled={effectiveRole !== 'super-admin'}
              onChange={(e) => setBranchId(Number(e.target.value))}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.prefix})
                </option>
              ))}
            </select>
          )}

          <input
            required
            minLength={8}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Portal Password (min 8 chars)"
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Create Staff Account
          </button>
        </div>
      </form>

      {/* Pending Customer Approvals */}
      {pendingUsers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Pending Customer Portal Approvals ({pendingUsers.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {pendingUsers.map((u) => (
              <div
                key={u.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-medium text-slate-900">{u.name}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    {u.email} · {u.phone} · {branches.find((b) => b.id === u.branchId)?.name}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleApprove(u.id, true)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprove(u.id, false)}
                    className="px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Password Reset Inline Form */}
      {resetUserId !== null && (
        <form
          onSubmit={handleResetPassword}
          className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3"
        >
          <div className="text-xs font-medium text-slate-800">
            Set new portal password for{' '}
            <span className="font-semibold">
              {users.find((u) => u.id === resetUserId)?.email}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              required
              minLength={8}
              type="password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Save Password
            </button>
            <button
              type="button"
              onClick={() => {
                setResetUserId(null);
                setResetPassword('');
              }}
              className="px-2.5 py-1.5 text-xs text-slate-600 border border-slate-300 rounded-lg bg-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Edit User Inline Form */}
      {editingUserId !== null && (
        <form
          onSubmit={handleSaveEditUser}
          className="bg-amber-50/70 border border-amber-300 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Edit User Account #{editingUserId}
            </h3>
            <button
              type="button"
              onClick={() => setEditingUserId(null)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={editUser.name}
              onChange={(e) => setEditUser({ ...editUser, name: e.target.value })}
              placeholder="Full Name"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <input
              required
              type="email"
              value={editUser.email}
              onChange={(e) => setEditUser({ ...editUser, email: e.target.value })}
              placeholder="Email / Login Username"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
            <input
              value={editUser.phone}
              onChange={(e) => setEditUser({ ...editUser, phone: e.target.value })}
              placeholder="Phone"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono"
            />
            {editUser.role !== 'customer' && (
              <select
                value={editUser.role}
                onChange={(e) => setEditUser({ ...editUser, role: e.target.value as UserRole })}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {effectiveRole === 'super-admin' && (
                  <>
                    <option value="super-admin">Super Admin (HQ)</option>
                    <option value="branch-manager">Branch Manager</option>
                  </>
                )}
                <option value="sales-staff">Sales Staff</option>
                <option value="technical-staff">NOC Engineer</option>
                <option value="maintenance-staff">Maintenance Staff</option>
              </select>
            )}
            {editUser.role !== 'super-admin' && (
              <select
                value={editUser.branchId}
                disabled={effectiveRole !== 'super-admin'}
                onChange={(e) => setEditUser({ ...editUser, branchId: Number(e.target.value) })}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg disabled:bg-slate-100"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.prefix})
                  </option>
                ))}
              </select>
            )}
            <input
              type="password"
              minLength={8}
              value={editUser.password}
              onChange={(e) => setEditUser({ ...editUser, password: e.target.value })}
              placeholder="New password (optional)"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg cursor-pointer"
            >
              {busy ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* Scoped User Directory */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-700" />
            Portal Accounts & Credentials Directory ({users.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Branch Scope</th>
                <th className="py-3 px-4">Password</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const branch = branches.find((b) => b.id === u.branchId);
                const canManageTarget =
                  effectiveRole === 'super-admin' ||
                  (effectiveRole === 'branch-manager' &&
                    u.role !== 'super-admin' &&
                    u.branchId === effectiveBranchId);
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{u.name}</div>
                      <div className="font-mono text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">
                      {u.role === 'customer' ? 'Customer' : STAFF_ROLE_LABELS[u.role] ?? u.role}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {branch ? `${branch.name} (${branch.code})` : 'Global HQ'}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      {u.passwordConfigured ? (
                        <span className="text-emerald-700">Set</span>
                      ) : (
                        <span className="text-amber-700">Not Set</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={u.isActive ? 'text-emerald-700' : 'text-red-700'}>
                        {u.isActive ? 'ACTIVE' : u.approvalStatus === 'pending' ? 'PENDING' : 'DISABLED'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canManageTarget && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetUserId(u.id);
                              setEditingUserId(null);
                              setResetPassword('');
                            }}
                            className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3 h-3" /> Password
                          </button>
                          {u.id !== activeUser.id && u.approvalStatus === 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(u)}
                              className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                            >
                              {u.isActive ? 'Disable' : 'Enable'}
                            </button>
                          )}
                          {u.id !== activeUser.id && (
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="px-2 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
