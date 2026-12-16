import { useQueryClient } from "@tanstack/react-query";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createApiClient } from "../api/client";
import {
  AuthContext,
  type AuthActionResult,
  type AuthContextValue,
} from "./authContext";
import { getSupabaseClient } from "./supabase";

export interface AuthProviderProps {
  clientOverride?: SupabaseClient | null;
  children: ReactNode;
}

export function AuthProvider({ clientOverride, children }: AuthProviderProps) {
  const supabase = clientOverride !== undefined ? clientOverride : getSupabaseClient();
  const queryClient = useQueryClient();

  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(supabase !== null);

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = session?.access_token ?? null;

  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setLoading(false);
      return;
    }

    let mounted = true;
    let previousUser: string | undefined;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      previousUser = data.session?.user.id;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      setLoading(false);
      if (!nextSession || (previousUser && previousUser !== nextSession.user.id)) {
        queryClient.clear();
      }
      previousUser = nextSession?.user.id;
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [supabase, queryClient]);

  const api = useMemo(
    () => createApiClient(() => tokenRef.current),
    []
  );

  const signUp = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error: "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
          needsEmailConfirmation: false,
        };
      }
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        return { error: error.message, needsEmailConfirmation: false };
      }
      if (data.session) {
        tokenRef.current = data.session.access_token;
        setSession(data.session);
      }
      return {
        error: null,
        needsEmailConfirmation: data.session === null,
      };
    },
    [supabase]
  );

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return {
          error: "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
          needsEmailConfirmation: false,
        };
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        return { error: error.message, needsEmailConfirmation: false };
      }
      tokenRef.current = data.session?.access_token ?? null;
      setSession(data.session ?? null);
      return { error: null, needsEmailConfirmation: false };
    },
    [supabase]
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) {
      return {
        error: "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
        needsEmailConfirmation: false,
      };
    }
    const redirectTo =
      typeof window !== "undefined" ? `${window.location.origin}/setup` : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: redirectTo ? { redirectTo } : undefined,
    });
    if (error) {
      return { error: error.message, needsEmailConfirmation: false };
    }
    return { error: null, needsEmailConfirmation: false };
  }, [supabase]);

  const signOut = useCallback(async (): Promise<void> => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    tokenRef.current = null;
    setSession(null);
    queryClient.clear();
  }, [supabase, queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      accessToken: session?.access_token ?? null,
      loading,
      isConfigured: supabase !== null,
      api,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
    }),
    [session, loading, supabase, api, signUp, signIn, signInWithGoogle, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
