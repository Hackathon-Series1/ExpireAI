import { useState, type ReactNode } from 'react';
import { Bell, Leaf, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import type { AppNotification } from '@/lib/types';

export interface NavItem {
  id: string;
  label: string;
}

export function AppShell({ nav, active, onNavigate, notifications, onMarkAllRead, children, headerRight }: {
  nav: NavItem[];
  active: string;
  onNavigate: (id: string) => void;
  notifications: AppNotification[];
  onMarkAllRead?: () => Promise<unknown> | void;
  children: ReactNode;
  headerRight?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { profile, signOut } = useAuth();
  const unread = notifications.filter((n) => !n.is_read).length;

  const navList = (
    <nav className="flex flex-col gap-1">
      {nav.map((item) => (
        <button
          key={item.id}
          onClick={() => { onNavigate(item.id); setMenuOpen(false); }}
          className={`text-left px-4 py-2.5 rounded-xl text-sm font-medium transition ${
            active === item.id
              ? 'bg-green-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
          }`}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#f6f8f4]">
      {/* top bar */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur border-b border-gray-100">
        <div className="flex items-center justify-between gap-3 px-4 lg:px-8 h-16">
          <div className="flex items-center gap-3">
            <button className="lg:hidden p-2 rounded-lg hover:bg-gray-100 text-gray-600" onClick={() => setMenuOpen(true)}>
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2">
              <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-green-600 text-white">
                <Leaf size={18} />
              </span>
              <div>
                <div className="font-bold text-gray-900 leading-tight">ExpireAI</div>
                <div className="text-[11px] text-gray-400 leading-tight">
                  {profile?.account_type === 'business'
                    ? profile.business_name || 'Business workspace'
                    : 'Household workspace'}
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {headerRight}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-xl hover:bg-gray-100 text-gray-600"
                aria-label="Notifications"
              >
                <Bell size={20} />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <NotificationPanel notifications={notifications} onMarkAllRead={onMarkAllRead} onClose={() => setNotifOpen(false)} onNavigate={onNavigate} />
              )}
            </div>
            <div className="hidden sm:block text-right">
              <div className="text-sm font-medium text-gray-900 leading-tight">{profile?.full_name}</div>
              <div className="text-[11px] text-gray-400 capitalize leading-tight">{profile?.account_type} account</div>
            </div>
            <button onClick={signOut} className="p-2 rounded-xl hover:bg-gray-100 text-gray-500" aria-label="Sign out" title="Sign out">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* desktop sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-16 self-start h-[calc(100vh-4rem)] overflow-y-auto px-3 py-4">
          {navList}
        </aside>

        {/* mobile drawer */}
        {menuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-gray-900/50" onClick={() => setMenuOpen(false)} />
            <div className="absolute left-0 top-0 h-full w-64 bg-white shadow-xl p-3">
              <div className="flex items-center justify-between px-2 py-2 mb-2">
                <span className="font-bold text-gray-900">Menu</span>
                <button onClick={() => setMenuOpen(false)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
                  <X size={18} />
                </button>
              </div>
              {navList}
            </div>
          </div>
        )}

        <main className="flex-1 min-w-0 px-4 lg:px-8 py-6 pb-16">{children}</main>
      </div>
    </div>
  );
}

function NotificationPanel({ notifications, onMarkAllRead, onClose, onNavigate }: {
  notifications: AppNotification[];
  onMarkAllRead?: () => Promise<unknown> | void;
  onClose: () => void;
  onNavigate: (id: string) => void;
}) {
  const { session } = useAuth();
  const priorityStyles = {
    critical: 'bg-red-50 text-red-700 border-red-100',
    high: 'bg-orange-50 text-orange-700 border-orange-100',
    medium: 'bg-amber-50 text-amber-700 border-amber-100',
    low: 'bg-gray-50 text-gray-600 border-gray-100',
  };

  const markAll = async () => {
    if (onMarkAllRead) {
      await onMarkAllRead();
      return;
    }
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0 || !session) return;
    await fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/notifications?id=in.(${unreadIds.join(',')})`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ is_read: true }),
    });
  };

  return (
    <div className="absolute right-0 top-12 w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-gray-100 overflow-hidden z-50">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
        <span className="text-sm font-semibold text-gray-900">Notifications</span>
        <button onClick={markAll} className="text-xs font-medium text-green-600 hover:text-green-700">
          Mark all read
        </button>
      </div>
      <div className="max-h-80 overflow-y-auto divide-y divide-gray-50">
        {notifications.length === 0 && (
          <div className="px-4 py-8 text-center text-sm text-gray-400">No notifications yet</div>
        )}
        {notifications.slice(0, 20).map((n) => (
          <div key={n.id} className={`px-4 py-3 ${!n.is_read ? 'bg-green-50/40' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <p className={`text-sm ${n.is_read ? 'text-gray-500' : 'text-gray-900 font-medium'}`}>{n.message}</p>
              <span className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${priorityStyles[n.priority]}`}>
                {n.priority}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3">
              <span className="text-[11px] text-gray-400">
                {new Date(n.created_at).toLocaleDateString()} {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
              {n.product_id && (
                <button
                  className="text-[11px] font-medium text-green-600 hover:underline"
                  onClick={() => { onNavigate('inventory'); onClose(); }}
                >
                  View inventory
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={() => { onNavigate('notifications'); onClose(); }}
        className="w-full px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 border-t border-gray-100"
      >
        Manage notifications
      </button>
    </div>
  );
}
