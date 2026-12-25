import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Clock,
  Edit3,
  ExternalLink,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  getGoogleAccessToken,
  initGoogleWorkspaceAuth,
  invalidateGoogleAccessToken,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../services/googleWorkspaceAuth';
import type { Branch, Complaint, Project } from '../shared/types';

interface FieldCalendarViewProps {
  branches: Branch[];
  projects: Project[];
  complaints: Complaint[];
}

interface CalendarListEntry {
  id: string;
  summary: string;
  primary?: boolean;
  timeZone?: string;
}

interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

type PendingMutation =
  | {
      type: 'create';
      calendarId: string;
      calendarName: string;
      payload: {
        summary: string;
        location: string;
        description: string;
        startIso: string;
        endIso: string;
      };
    }
  | {
      type: 'update';
      calendarId: string;
      calendarName: string;
      eventId: string;
      payload: {
        summary: string;
        location: string;
        description: string;
        startIso: string;
        endIso: string;
      };
    }
  | {
      type: 'delete';
      calendarId: string;
      calendarName: string;
      eventId: string;
      eventSummary: string;
    };

function toLocalDateTimeInput(isoOrDate?: string): string {
  const date = isoOrDate ? new Date(isoOrDate) : new Date(Date.now() + 3600 * 1000);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const FieldCalendarView: React.FC<FieldCalendarViewProps> = ({
  branches,
  projects,
  complaints,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [calendars, setCalendars] = useState<CalendarListEntry[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('primary');
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [formState, setFormState] = useState(() => {
    const start = new Date(Date.now() + 2 * 3600 * 1000);
    const end = new Date(start.getTime() + 3600 * 1000);
    return {
      summary: '',
      location: branches[0]?.address ?? '',
      description: '',
      startLocal: toLocalDateTimeInput(start.toISOString()),
      endLocal: toLocalDateTimeInput(end.toISOString()),
    };
  });

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [mutating, setMutating] = useState(false);

  const loadCalendarWorkspace = useCallback(async (accessToken: string, calendarIdOverride?: string) => {
    setLoadingEvents(true);
    setApiError(null);
    try {
      const calRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (calRes.status === 401) {
        invalidateGoogleAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Your Google Calendar session expired. Please sign in again.');
        return;
      }
      if (!calRes.ok) {
        throw new Error(`Unable to fetch Google Calendars (${calRes.status}).`);
      }
      const calData = (await calRes.json()) as { items?: CalendarListEntry[] };
      const list = calData.items ?? [];
      setCalendars(list);

      const resolvedCalendarId =
        calendarIdOverride ??
        (list.find((c) => c.primary)?.id || list[0]?.id || 'primary');
      setSelectedCalendarId(resolvedCalendarId);

      const timeMin = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const evRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          resolvedCalendarId
        )}/events?timeMin=${encodeURIComponent(timeMin)}&singleEvents=true&orderBy=startTime&maxResults=25`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (evRes.status === 401) {
        invalidateGoogleAccessToken();
        setToken(null);
        setNeedsAuth(true);
        setAuthNotice('Your Google Calendar session expired. Please sign in again.');
        return;
      }
      if (!evRes.ok) {
        throw new Error(`Unable to fetch Calendar events (${evRes.status}).`);
      }
      const evData = (await evRes.json()) as { items?: GoogleCalendarEvent[] };
      setEvents(evData.items ?? []);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to communicate with Google Calendar.');
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void loadCalendarWorkspace(accessToken);
      },
      () => {
        setGoogleUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [loadCalendarWorkspace]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await signInWithGoogleWorkspace();
      if (result) {
        setGoogleUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        await loadCalendarWorkspace(result.accessToken);
      }
    } catch {
      setAuthNotice('Google sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await signOutGoogleWorkspace();
    setCalendars([]);
    setEvents([]);
    setToken(null);
    setGoogleUser(null);
    setNeedsAuth(true);
  };

  const selectedCalendarName =
    calendars.find((c) => c.id === selectedCalendarId)?.summary ?? 'Primary Calendar';

  const handleSelectProjectTemplate = (projectId: string) => {
    const proj = projects.find((p) => String(p.id) === projectId);
    if (!proj) return;
    const branch = branches.find((b) => b.id === proj.branchId);
    setEditingEventId(null);
    setFormState((prev) => ({
      ...prev,
      summary: `Fiber Rollout: ${proj.name}`,
      location: branch ? `${branch.name}, ${branch.city}` : prev.location,
      description: `${proj.description} (Progress: ${proj.progressPercent}%)`,
    }));
  };

  const handleSelectComplaintTemplate = (complaintId: string) => {
    const comp = complaints.find((c) => String(c.id) === complaintId);
    if (!comp) return;
    const branch = branches.find((b) => b.id === comp.branchId);
    setEditingEventId(null);
    setFormState((prev) => ({
      ...prev,
      summary: `Field Dispatch: ${comp.subject}`,
      location: branch ? `${branch.address}, ${branch.city}` : prev.location,
      description: `Ticket #${comp.id} (${comp.priority}): ${comp.description}`,
    }));
  };

  const handleStartEdit = (ev: GoogleCalendarEvent) => {
    setEditingEventId(ev.id);
    setFormState({
      summary: ev.summary ?? '',
      location: ev.location ?? '',
      description: ev.description ?? '',
      startLocal: toLocalDateTimeInput(ev.start?.dateTime ?? ev.start?.date),
      endLocal: toLocalDateTimeInput(ev.end?.dateTime ?? ev.end?.date),
    });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.summary.trim() || !formState.startLocal || !formState.endLocal) return;

    const startIso = new Date(formState.startLocal).toISOString();
    const endIso = new Date(formState.endLocal).toISOString();
    const payload = {
      summary: formState.summary.trim(),
      location: formState.location.trim(),
      description: formState.description.trim(),
      startIso,
      endIso,
    };

    if (editingEventId) {
      setPendingMutation({
        type: 'update',
        calendarId: selectedCalendarId,
        calendarName: selectedCalendarName,
        eventId: editingEventId,
        payload,
      });
    } else {
      setPendingMutation({
        type: 'create',
        calendarId: selectedCalendarId,
        calendarName: selectedCalendarName,
        payload,
      });
    }
  };

  const executeConfirmedMutation = async () => {
    if (!pendingMutation) return;
    const activeToken = (await getGoogleAccessToken()) ?? token;
    if (!activeToken) {
      setPendingMutation(null);
      setNeedsAuth(true);
      return;
    }

    setMutating(true);
    setApiError(null);
    try {
      if (pendingMutation.type === 'delete') {
        const res = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
            pendingMutation.calendarId
          )}/events/${encodeURIComponent(pendingMutation.eventId)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${activeToken}` },
          }
        );
        if (res.status === 401) {
          invalidateGoogleAccessToken();
          setNeedsAuth(true);
          return;
        }
        if (!res.ok) {
          throw new Error(`Delete event failed (${res.status}).`);
        }
      } else {
        const method = pendingMutation.type === 'update' ? 'PATCH' : 'POST';
        const url =
          pendingMutation.type === 'update'
            ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
                pendingMutation.calendarId
              )}/events/${encodeURIComponent(pendingMutation.eventId)}`
            : `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
                pendingMutation.calendarId
              )}/events`;

        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${activeToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            summary: pendingMutation.payload.summary,
            location: pendingMutation.payload.location,
            description: pendingMutation.payload.description,
            start: { dateTime: pendingMutation.payload.startIso },
            end: { dateTime: pendingMutation.payload.endIso },
          }),
        });
        if (res.status === 401) {
          invalidateGoogleAccessToken();
          setNeedsAuth(true);
          return;
        }
        if (!res.ok) {
          throw new Error(`Calendar update failed (${res.status}).`);
        }
        setEditingEventId(null);
        setFormState((prev) => ({ ...prev, summary: '', description: '' }));
      }

      setPendingMutation(null);
      await loadCalendarWorkspace(activeToken, pendingMutation.calendarId);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Calendar action failed.');
      setPendingMutation(null);
    } finally {
      setMutating(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
        Checking Google Calendar connection status...
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 shadow-sm text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-slate-900 text-amber-400 flex items-center justify-center mx-auto">
          <CalendarIcon className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-slate-950">
            Connect Google Calendar for Field Dispatch
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
            Sign in with your Google Workspace account to view branch installation schedules, sync
            fiber rollout milestones, and manage field maintenance events directly on your live
            Google Calendar.
          </p>
        </div>

        {authNotice && (
          <div className="p-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg max-w-md mx-auto">
            {authNotice}
          </div>
        )}

        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={isLoggingIn}
            onClick={handleGoogleLogin}
            className="inline-flex items-center gap-3 px-5 py-2.5 bg-white border border-slate-300 rounded-lg shadow-xs hover:bg-slate-50 active:bg-slate-100 text-sm font-semibold text-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connected Account Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <CalendarIcon className="w-5 h-5 text-amber-600 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Google Calendar Connected
            </div>
            <div className="text-xs text-slate-500">
              {googleUser?.displayName || googleUser?.email || 'Authenticated Google Account'}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {calendars.length > 0 && (
            <select
              aria-label="Select Google Calendar"
              value={selectedCalendarId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedCalendarId(nextId);
                if (token) void loadCalendarWorkspace(token, nextId);
              }}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
            >
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.summary} {c.primary ? '(Primary)' : ''}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => token && void loadCalendarWorkspace(token, selectedCalendarId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleGoogleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect Google
          </button>
        </div>
      </div>

      {apiError && (
        <div className="p-3.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-4">
          <span>{apiError}</span>
          <button
            type="button"
            onClick={() => token && void loadCalendarWorkspace(token, selectedCalendarId)}
            className="px-3 py-1 text-xs font-semibold bg-white border border-red-300 rounded-lg cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Events List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900">
              Upcoming Schedule ({selectedCalendarName})
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {events.length} event(s)
            </span>
          </div>

          {loadingEvents ? (
            <div className="space-y-3 py-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl text-sm text-slate-500">
              No upcoming events found in this Google Calendar. Use the scheduler to add a fiber
              installation or maintenance visit.
            </div>
          ) : (
            <div className="space-y-3">
              {events.map((ev) => {
                const startLabel = ev.start?.dateTime
                  ? new Date(ev.start.dateTime).toLocaleString()
                  : ev.start?.date ?? 'Scheduled';
                return (
                  <div
                    key={ev.id}
                    className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="font-display text-sm font-semibold text-slate-900 truncate">
                        {ev.summary || '(Untitled Event)'}
                      </div>
                      <div className="text-xs text-slate-600 flex items-center gap-1.5 font-mono">
                        <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        {startLabel}
                      </div>
                      {ev.location && (
                        <div className="text-xs text-slate-500 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {ev.location}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {ev.htmlLink && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${ev.summary || 'event'} in Google Calendar`}
                          className="p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStartEdit(ev)}
                        aria-label={`Edit ${ev.summary || 'event'}`}
                        className="p-2 text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingMutation({
                            type: 'delete',
                            calendarId: selectedCalendarId,
                            calendarName: selectedCalendarName,
                            eventId: ev.id,
                            eventSummary: ev.summary || '(Untitled Event)',
                          })
                        }
                        aria-label={`Delete ${ev.summary || 'event'}`}
                        className="p-2 text-red-600 hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Create / Edit Event Form */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-amber-600" />
              {editingEventId ? 'Edit Calendar Event' : 'Schedule Dispatch Event'}
            </h2>
            {editingEventId && (
              <button
                type="button"
                onClick={() => {
                  setEditingEventId(null);
                  setFormState((prev) => ({ ...prev, summary: '', description: '' }));
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {!editingEventId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <select
                aria-label="Prefill from Fiber Project"
                defaultValue=""
                onChange={(e) => handleSelectProjectTemplate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="">Prefill from Project...</option>
                {projects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Prefill from Support Ticket"
                defaultValue=""
                onChange={(e) => handleSelectComplaintTemplate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="">Prefill from Ticket...</option>
                {complaints.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    #{c.id}: {c.subject}
                  </option>
                ))}
              </select>
            </div>
          )}

          <form onSubmit={handleSubmitForm} className="space-y-3">
            <div>
              <label htmlFor="cal-summary" className="block text-xs font-medium text-slate-700 mb-1">
                Event Title
              </label>
              <input
                id="cal-summary"
                required
                type="text"
                value={formState.summary}
                onChange={(e) => setFormState({ ...formState, summary: e.target.value })}
                placeholder="e.g. Chak 124 SB ODF Splicing Inspection"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cal-start" className="block text-xs font-medium text-slate-700 mb-1">
                  Start Time
                </label>
                <input
                  id="cal-start"
                  required
                  type="datetime-local"
                  value={formState.startLocal}
                  onChange={(e) => setFormState({ ...formState, startLocal: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cal-end" className="block text-xs font-medium text-slate-700 mb-1">
                  End Time
                </label>
                <input
                  id="cal-end"
                  required
                  type="datetime-local"
                  value={formState.endLocal}
                  onChange={(e) => setFormState({ ...formState, endLocal: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cal-location" className="block text-xs font-medium text-slate-700 mb-1">
                Location / Branch
              </label>
              <input
                id="cal-location"
                type="text"
                value={formState.location}
                onChange={(e) => setFormState({ ...formState, location: e.target.value })}
                placeholder="Address or Branch PoP"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="cal-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Field Notes
              </label>
              <textarea
                id="cal-desc"
                rows={3}
                value={formState.description}
                onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                placeholder="Required ONUs, fiber drum length, technician assignment..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              {editingEventId ? 'Review & Update Event' : 'Review & Add to Google Calendar'}
            </button>
          </form>
        </div>
      </div>

      {/* Explicit Confirmation Modal Required Before Mutating/Deleting Google Calendar Data */}
      {pendingMutation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cal-confirm-title"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <h3 id="cal-confirm-title" className="font-display text-base font-bold text-slate-900">
                  {pendingMutation.type === 'delete'
                    ? 'Delete Google Calendar Event?'
                    : pendingMutation.type === 'update'
                      ? 'Update Google Calendar Event?'
                      : 'Create Google Calendar Event?'}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {pendingMutation.type === 'delete'
                    ? `Are you sure you want to permanently delete "${pendingMutation.eventSummary}" from "${pendingMutation.calendarName}"?`
                    : `${
                        pendingMutation.type === 'update' ? 'Apply changes to' : 'Schedule'
                      } "${pendingMutation.payload.summary}" in "${pendingMutation.calendarName}" from ${new Date(
                        pendingMutation.payload.startIso
                      ).toLocaleString()} to ${new Date(
                        pendingMutation.payload.endIso
                      ).toLocaleString()}?`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={mutating}
                onClick={() => setPendingMutation(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={executeConfirmedMutation}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer ${
                  pendingMutation.type === 'delete'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {mutating
                  ? 'Applying...'
                  : pendingMutation.type === 'delete'
                    ? 'Confirm Delete'
                    : pendingMutation.type === 'update'
                      ? 'Confirm Update'
                      : 'Confirm Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
