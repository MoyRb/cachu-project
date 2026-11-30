"use client";

import { useEffect, useState } from "react";

import {
  clearKitchenSession,
  getStoredKitchenSession,
  isKitchenDev,
  persistKitchenRole,
  persistKitchenUserId,
} from "@/lib/kitchen/auth";
import type { KitchenRole } from "@/lib/kitchen/auth";
import { supabaseBrowser } from "@/lib/supabase/client";

export function useKitchenRole(defaultRole: KitchenRole) {
  const [role, setRole] = useState<KitchenRole>(() => {
    const session = getStoredKitchenSession();
    return session?.role ?? defaultRole;
  });
  const [userId, setUserId] = useState<number>(() => {
    const session = getStoredKitchenSession();
    return session?.userId ?? 1;
  });
  const [hasSession, setHasSession] = useState<boolean>(() => {
    return getStoredKitchenSession() !== null;
  });
  const [isReady, setIsReady] = useState(true);  // always ready after lazy init
  const [accessToken, setAccessToken] = useState<string>("");

  useEffect(() => {
    supabaseBrowser.auth.getSession().then(({ data }) => {
      setAccessToken(data.session?.access_token ?? "");
    });
    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange(
      (_event, session) => {
        setAccessToken(session?.access_token ?? "");
      }
    );
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!hasSession) {
      return;
    }

    persistKitchenRole(role);
  }, [hasSession, role]);

  useEffect(() => {
    if (!hasSession) {
      return;
    }

    persistKitchenUserId(userId);
  }, [hasSession, userId]);

  const clearSession = () => {
    clearKitchenSession();
    setRole(defaultRole);
    setUserId(1);
    setHasSession(false);
  };

  return {
    role,
    setRole,
    userId,
    setUserId,
    accessToken,
    hasSession,
    isReady,
    clearSession,
    isDev: isKitchenDev(),
  };
}
