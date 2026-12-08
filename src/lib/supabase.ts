import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && publishableKey);
export const supabase = isSupabaseConfigured
  ? createClient(url!, publishableKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error("Configuration Supabase manquante. Vérifie VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.");
  }
  return supabase;
}

async function unwrap<T>(result: { data: T | null; error: any }): Promise<T> {
  if (result.error) {
    const context = result.error.context;
    if (context && typeof context.json === "function") {
      try {
        const payload = await context.json();
        throw new Error(payload?.error || result.error.message);
      } catch (error) {
        if (error instanceof Error && error.message !== result.error.message) throw error;
      }
    }
    throw new Error(result.error.message || "Erreur de connexion.");
  }
  if (!result.data) throw new Error("Le serveur n'a retourné aucune donnée.");
  if ((result.data as any).error) throw new Error((result.data as any).error);
  return result.data;
}

export async function callAuth(payload: { pseudo: string; password: string; mode: "login" | "register" }) {
  const result = await requireSupabase().functions.invoke("nexora-auth", { body: payload });
  return unwrap<{ email: string; pseudo: string }>(result);
}

export async function callApi<T = any>(payload: Record<string, unknown>): Promise<T> {
  const result = await requireSupabase().functions.invoke("nexora-api", { body: payload });
  return unwrap<T>(result);
}
