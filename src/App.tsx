import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useInventory } from '@/lib/useInventory';
import { LandingPage } from '@/pages/LandingPage';
import { AuthPage } from '@/pages/AuthPage';
import { HouseholdApp } from '@/pages/HouseholdApp';
import { BusinessApp } from '@/pages/BusinessApp';
import { Spinner } from '@/components/ui';

type Screen = { page: 'landing' } | { page: 'auth'; mode: 'login' | 'register' };

function Inner() {
  const { session, profile, loading: authLoading } = useAuth();
  const inv = useInventory();
  const [screen, setScreen] = useState<Screen>({ page: 'landing' });

  // Signed-in users always land in the app; when they sign out they return to the cover page.
  useEffect(() => {
    if (session) setScreen({ page: 'landing' });
  }, [session]);

  if (authLoading || (session && inv.loading)) {
    return (
      <div className="min-h-screen bg-[#f6f8f4] flex items-center justify-center">
        <Spinner className="text-green-600" size={30} />
      </div>
    );
  }

  if (session && profile) {
    return profile.account_type === 'business' ? <BusinessApp inv={inv} /> : <HouseholdApp inv={inv} />;
  }

  if (screen.page === 'auth') {
    return <AuthPage initialMode={screen.mode} onBack={() => setScreen({ page: 'landing' })} />;
  }

  return (
    <LandingPage
      onEnter={(mode) => setScreen({ page: 'auth', mode })}
    />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Inner />
    </AuthProvider>
  );
}
