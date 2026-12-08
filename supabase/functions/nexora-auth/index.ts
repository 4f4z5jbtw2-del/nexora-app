import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const { pseudo, password, mode } = await req.json();
    const cleanPseudo = String(pseudo ?? "").trim();
    const cleanPassword = String(password ?? "");
    if (!/^[\p{L}\p{N}._-]{3,20}$/u.test(cleanPseudo)) {
      return json({ error: "Le pseudonyme doit contenir 3 à 20 caractères : lettres, chiffres, point, tiret ou underscore." }, 400);
    }
    if (cleanPassword.length < 8 || cleanPassword.length > 72) {
      return json({ error: "Le mot de passe doit contenir entre 8 et 72 caractères." }, 400);
    }
    if (mode !== "login" && mode !== "register") return json({ error: "Mode de connexion invalide." }, 400);

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: existing, error: lookupError } = await admin
      .from("players").select("id,pseudo,auth_user_id")
      .ilike("pseudo", cleanPseudo).maybeSingle();
    if (lookupError) throw lookupError;
    if (mode === "login" && !existing) return json({ error: "Pseudonyme ou mot de passe incorrect." }, 401);
    if (mode === "register" && existing) return json({ error: "Ce pseudonyme est déjà utilisé." }, 409);

    // This legacy RPC validates the bcrypt hash and creates the player on first registration.
    const { data: player, error: loginError } = await admin.rpc("nexora_login", {
      p_pseudo: cleanPseudo,
      p_password: cleanPassword,
    });
    if (loginError) return json({ error: loginError.message }, 401);

    const email = `${player.id}@accounts.nexora.invalid`;
    let authUserId: string | null = existing?.auth_user_id ?? null;

    if (authUserId) {
      const { error } = await admin.auth.admin.updateUserById(authUserId, {
        password: cleanPassword,
        email,
        email_confirm: true,
        user_metadata: { pseudo: player.pseudo },
      });
      if (error) throw error;
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: cleanPassword,
        email_confirm: true,
        user_metadata: { pseudo: player.pseudo },
      });
      if (error) throw error;
      authUserId = data.user.id;
      const { error: linkError } = await admin.from("players")
        .update({ auth_user_id: authUserId }).eq("id", player.id);
      if (linkError) throw linkError;
    }

    return json({ email, pseudo: player.pseudo });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erreur interne." }, 400);
  }
});
