'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';

export type StaffRole = 'ADMIN' | 'PLANCHA' | 'FREIDORA' | 'EMPAQUETADO' | 'CAJA';

export interface StaffSession {
  role: StaffRole | null;
  userId: string | null;
  accessToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signOut: () => Promise<void>;
}

async function fetchStaffMe(accessToken: string): Promise<{ role: StaffRole; userId: string } | null> {
  try {
    const response = await fetch('/api/staff/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return null;
    return response.json();
  } catch {
    return null;
  }
}

export function useStaffSession(): StaffSession {
  const [role, setRole] = useState<StaffRole | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cancelled = false;

    async function initSession() {
      const { data: { session } } = await supabaseBrowser.auth.getSession();

      if (cancelled) return;

      if (!session) {
        setRole(null);
        setUserId(null);
        setAccessToken(null);
        setIsLoading(false);
        return;
      }

      const token = session.access_token;
      const staffData = await fetchStaffMe(token);

      if (cancelled) return;

      if (staffData) {
        setRole(staffData.role);
        setUserId(staffData.userId);
        setAccessToken(token);
      } else {
        setRole(null);
        setUserId(null);
        setAccessToken(null);
      }
      setIsLoading(false);
    }

    initSession();

    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange(
      async (event, session) => {
        if (cancelled) return;

        if (!session) {
          setRole(null);
          setUserId(null);
          setAccessToken(null);
          setIsLoading(false);
          return;
        }

        const token = session.access_token;
        setIsLoading(true);
        const staffData = await fetchStaffMe(token);

        if (cancelled) return;

        if (staffData) {
          setRole(staffData.role);
          setUserId(staffData.userId);
          setAccessToken(token);
        } else {
          setRole(null);
          setUserId(null);
          setAccessToken(null);
        }
        setIsLoading(false);
      }
    );

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    await supabaseBrowser.auth.signOut();
  };

  return {
    role,
    userId,
    accessToken,
    isLoading,
    isAuthenticated: role !== null && userId !== null,
    signOut,
  };
}
