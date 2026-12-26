import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Check, CheckCheck, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { PortalNotification } from '../shared/types';

interface NotificationCenterProps {
  activeUserId: number;
  initialNotifications: PortalNotification[];
  onNavigateView?: (view: string) => void;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  activeUserId,
  initialNotifications,
  onNavigateView,
}) => {
  const [items, setItems] = useState<PortalNotification[]>(initialNotifications);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<PortalNotification | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const seenIdsRef = useRef<Set<number>>(new Set(initialNotifications.map((n) => n.id)));
  const initializedRef = useRef(false);

  useEffect(() => {
    setItems(initialNotifications);
    if (!initializedRef.current) {
      seenIdsRef.current = new Set(initialNotifications.map((n) => n.id));
      initializedRef.current = true;
    }
  }, [initialNotifications]);

  const showNativeNotification = useCallback((notif: PortalNotification) => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(notif.title, {
              body: notif.body,
              icon: '/brand/nexgen-mark.png',
              tag: `nexgen-notif-${notif.id}`,
            })
          )
          .catch(() => {
            new Notification(notif.title, { body: notif.body, icon: '/brand/nexgen-mark.png' });
          });
      } else {
        new Notification(notif.title, { body: notif.body, icon: '/brand/nexgen-mark.png' });
      }
    } catch {
      // Browser may block background notifications in restricted contexts.
    }
  }, []);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const latest = await apiRequest<PortalNotification[]>('/api/notifications');
        if (!active || !Array.isArray(latest)) return;
        setItems(latest);
        const newestUnread = latest.find(
          (n) => !seenIdsRef.current.has(n.id) && !n.readByUserIds.includes(activeUserId)
        );
        latest.forEach((n) => seenIdsRef.current.add(n.id));
        if (newestUnread) {
          setToast(newestUnread);
          showNativeNotification(newestUnread);
        }
      } catch {
        // Ignore transient network polling errors.
      }
    };
    const timer = window.setInterval(poll, 25000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeUserId, showNativeNotification]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const unreadCount = items.filter((n) => !n.readByUserIds.includes(activeUserId)).length;

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      // Ignore permission request errors.
    }
  };

  const handleMarkRead = async (notif: PortalNotification) => {
    if (!notif.readByUserIds.includes(activeUserId)) {
      try {
        await apiRequest(`/api/notifications/${notif.id}/read`, { method: 'POST' });
        setItems((prev) =>
          prev.map((item) =>
            item.id === notif.id
              ? { ...item, readByUserIds: [...item.readByUserIds, activeUserId] }
              : item
          )
        );
      } catch {
        // Leave state unchanged on error.
      }
    }
    if (notif.linkView && onNavigateView) {
      onNavigateView(notif.linkView);
      setOpen(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setItems((prev) =>
        prev.map((item) =>
          item.readByUserIds.includes(activeUserId)
            ? item
            : { ...item, readByUserIds: [...item.readByUserIds, activeUserId] }
        )
      );
    } catch {
      // Ignore error.
    }
  };

  return (
    <div className="relative no-print">
      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        onClick={() => setOpen((prev) => !prev)}
        className="relative p-2 text-slate-700 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
            <div>
              <div className="text-xs font-bold text-slate-900">Notifications</div>
              <div className="text-[11px] text-slate-500">
                {unreadCount} unread alert{unreadCount === 1 ? '' : 's'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> Read all
                </button>
              )}
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {typeof window !== 'undefined' && 'Notification' in window && permission !== 'granted' && (
            <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-2">
              <div className="text-[11px] text-blue-900">
                {permission === 'denied'
                  ? 'Browser alerts blocked in settings.'
                  : 'Enable desktop & mobile pop-up alerts.'}
              </div>
              {permission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 cursor-pointer shrink-0"
                >
                  <BellRing className="w-3 h-3" /> Enable
                </button>
              )}
            </div>
          )}

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                You&apos;re all caught up. No notifications yet.
              </div>
            ) : (
              items.slice(0, 25).map((notif) => {
                const isRead = notif.readByUserIds.includes(activeUserId);
                return (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => void handleMarkRead(notif)}
                    className={`w-full text-left px-4 py-3 hover:bg-slate-50 cursor-pointer transition-colors ${
                      isRead ? 'bg-white' : 'bg-blue-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{notif.title}</span>
                      {!isRead ? (
                        <span className="w-2 h-2 rounded-full bg-blue-600 mt-1 shrink-0" />
                      ) : (
                        <Check className="w-3 h-3 text-slate-400 mt-0.5 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{notif.body}</p>
                    <div className="text-[10px] font-mono text-slate-400 mt-1">
                      {notif.category.toUpperCase()} · {notif.createdAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-[60] max-w-sm w-full bg-slate-900 text-white border border-slate-700 rounded-xl shadow-2xl p-4 flex items-start gap-3"
        >
          <BellRing className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold">{toast.title}</div>
            <div className="text-[11px] text-slate-300 mt-0.5">{toast.body}</div>
          </div>
          <button
            type="button"
            aria-label="Dismiss popup"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
