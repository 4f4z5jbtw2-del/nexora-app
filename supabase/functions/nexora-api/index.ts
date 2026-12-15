import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const shuffle = <T>(items: T[]) => [...items].sort(() => Math.random() - 0.5);
const slugify = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Connexion requise." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Session invalide. Reconnecte-toi." }, 401);

    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: player, error: playerError } = await db.from("players")
      .select("id,pseudo,total_score,total_points")
      .eq("auth_user_id", authData.user.id).single();
    if (playerError || !player) return json({ error: "Profil NEXORA introuvable." }, 403);

    const body = await req.json();
    const action = String(body.action ?? "");
    const playerId = player.id as string;

    async function translatedQuestions(rows: any[], language: string) {
      if (!rows.length) return [];
      const ids = rows.map((q) => q.id);
      const { data: translations } = await db.from("question_translations")
        .select("question_id,language,question,options,explanation")
        .in("question_id", ids).eq("language", language);
      const map = new Map((translations ?? []).map((t: any) => [String(t.question_id), t]));
      return rows.map((q) => {
        const tr: any = map.get(String(q.id));
        return { id: q.id, prompt: tr?.question ?? q.question,
          options: tr?.options ?? q.options, explanation: tr?.explanation ?? q.explanation ?? "",
          position: q.position ?? 0, missingTranslation: !tr };
      });
    }

    async function categoryNameFromSlug(categorySlug: string | null) {
      if (!categorySlug) return null;
      const { data, error } = await db.from("questions").select("category").limit(1000);
      if (error) throw error;
      const match = [...new Set((data ?? []).map((q: any) => q.category as string))]
        .find((name) => slugify(name) === categorySlug);
      if (!match) throw new Error("Catégorie introuvable.");
      return match;
    }

    async function questionsFor(difficulty: string, categorySlug: string | null) {
      const categoryName = await categoryNameFromSlug(categorySlug);
      let query = db.from("questions")
        .select("id,category,question,options,correct_index,explanation,difficulty")
        .eq("difficulty", difficulty);
      if (categoryName) query = query.eq("category", categoryName);
      const { data, error } = await query.limit(1000);
      if (error) throw error;
      return shuffle(data ?? []).slice(0, 10).map((q: any, i: number) => ({ ...q, position: i + 1 }));
    }

    if (action === "profile") {
      const [{ data: avatar }, { data: loadout }] = await Promise.all([
        db.from("player_profiles").select("*").eq("player_id", playerId).maybeSingle(),
        db.from("player_loadouts").select("*").eq("player_id", playerId).maybeSingle(),
      ]);
      return json({ player: { ...player, total_points: Math.max(player.total_points ?? 0, player.total_score ?? 0) }, avatar, loadout });
    }

    if (action === "catalog") {
      const { data: questions, error } = await db.from("questions").select("category,difficulty");
      if (error) throw error;
      const difficultyCounts: Record<string, number> = {};
      const categoryCounts: Record<string, number> = {};
      for (const q of questions ?? []) {
        difficultyCounts[q.difficulty] = (difficultyCounts[q.difficulty] ?? 0) + 1;
        categoryCounts[q.category] = (categoryCounts[q.category] ?? 0) + 1;
      }
      const categories = Object.entries(categoryCounts).map(([label,count]) => ({ slug: slugify(label), label, count }))
        .sort((a,b) => a.label.localeCompare(b.label, "fr"));
      const { data: languageRows, error: languageError } = await db.from("question_translations").select("language");
      if (languageError) throw languageError;
      const contentLanguages = [...new Set((languageRows ?? []).map((row: any) => row.language))].sort();
      return json({ categories, difficultyCounts, questionTotal: questions?.length ?? 0, contentLanguages });
    }

    if (action === "leaderboard") {
      const { data, error } = await db.from("players").select("pseudo,total_score,total_points").limit(500);
      if (error) throw error;
      const rows = (data ?? []).map((p: any) => ({ pseudo: p.pseudo, total_points: Math.max(p.total_points ?? 0, p.total_score ?? 0) }));
      rows.sort((a: any, b: any) => b.total_points - a.total_points);
      return json({ ranking: rows.slice(0,100) });
    }

    if (action === "start_solo") {
      const difficulty = String(body.difficulty ?? "medium");
      const language = ["fr", "en", "es"].includes(body.language) ? body.language : "fr";
      const category = body.category ? String(body.category) : null;
      const questions = await questionsFor(difficulty, category);
      if (!questions.length) return json({ error: "Pas encore de questions pour cette difficulté et cette catégorie." }, 409);
      const questionIds = questions.map((q: any) => q.id);
      const { data: run, error: runError } = await db.from("nexora_solo_runs").insert({
        player_id: playerId, language, difficulty, category, question_ids: questionIds,
        current_question: 0, status: "playing", question_started_at: new Date().toISOString(),
      }).select("id").single();
      if (runError) throw runError;
      const visible = await translatedQuestions(questions, language);
      return json({ runId: run.id, questions: visible, contentLanguage: language, fallback: visible.some((q: any) => q.missingTranslation) });
    }

    if (action === "answer_solo") {
      const { data, error } = await db.rpc("nexora_record_solo_answer", {
        p_run_id: body.runId, p_player_id: playerId,
        p_question_id: Number(body.questionId), p_answer_index: Number(body.answerIndex),
      });
      if (error) throw error;
      return json({ result: data });
    }

    if (action === "create_room") {
      const language = ["fr", "en", "es"].includes(body.language) ? body.language : "fr";
      const difficulty = ["easy", "medium", "hard", "expert"].includes(body.difficulty) ? body.difficulty : "medium";
      const maxPlayers = Math.min(5, Math.max(2, Number(body.maxPlayers ?? 5)));
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const bytes = crypto.getRandomValues(new Uint8Array(6));
      const code = Array.from(bytes).map((n) => alphabet[n % alphabet.length]).join("");
      const { data: game, error } = await db.from("games").insert({
        code, host_id: playerId, status: "waiting", language, difficulty,
        category: body.category || null, max_players: maxPlayers, question_ids: [],
      }).select("id,code,host_id,status,language,difficulty,category,max_players").single();
      if (error) throw error;
      const { error: joinError } = await db.from("game_players").insert({ game_id: game.id, player_id: playerId, score: 0 });
      if (joinError) throw joinError;
      return json({ room: game });
    }

    if (action === "join_room") {
      const code = String(body.code ?? "").trim().toUpperCase();
      const { data: game, error } = await db.from("games")
        .select("id,code,host_id,status,language,difficulty,category,max_players")
        .eq("code", code).eq("status", "waiting").single();
      if (error || !game) return json({ error: "Salle introuvable ou déjà commencée." }, 404);
      const { count, error: countError } = await db.from("game_players")
        .select("id", { count: "exact", head: true }).eq("game_id", game.id);
      if (countError) throw countError;
      const { data: existing } = await db.from("game_players").select("id")
        .eq("game_id", game.id).eq("player_id", playerId).maybeSingle();
      if (!existing && (count ?? 0) >= game.max_players) return json({ error: "Cette salle est complète." }, 409);
      if (!existing) {
        const { error: insertError } = await db.from("game_players").insert({ game_id: game.id, player_id: playerId, score: 0 });
        if (insertError) throw insertError;
      }
      return json({ room: game });
    }

    if (action === "start_room") {
      const { data: game, error } = await db.from("games").select("*").eq("id", body.roomId).single();
      if (error || !game) throw new Error("Salle introuvable.");
      if (game.host_id !== playerId) throw new Error("Seul l’hôte peut lancer la partie.");
      const { count } = await db.from("game_players").select("id", { count: "exact", head: true }).eq("game_id", game.id);
      if ((count ?? 0) < 2) throw new Error("Il faut au moins deux joueurs pour commencer.");
      const questions = await questionsFor(game.difficulty, game.category);
      if (!questions.length) throw new Error("Aucune question disponible pour ces critères.");
      const ids = questions.map((q: any) => q.id);
      const { data: started, error: startError } = await db.rpc("nexora_start_game", {
        p_game_id: game.id, p_host_id: playerId, p_question_ids: ids,
      });
      if (startError) throw startError;
      return json({ started });
    }

    if (action === "room_state") {
      const roomId = String(body.roomId ?? "");
      const { data: membership, error: membershipError } = await db.from("game_players")
        .select("id").eq("game_id", roomId).eq("player_id", playerId).maybeSingle();
      if (membershipError) throw membershipError;
      if (!membership) return json({ error: "Tu ne fais pas partie de cette salle." }, 403);
      await db.rpc("nexora_tick_game", { p_game_id: roomId });
      const { data: game, error } = await db.from("games").select("*").eq("id", roomId).single();
      if (error || !game) throw new Error("Salle introuvable.");
      const { data: memberships, error: membersError } = await db.from("game_players")
        .select("player_id,score").eq("game_id", roomId).order("joined_at");
      if (membersError) throw membersError;
      const ids = (memberships ?? []).map((m: any) => m.player_id);
      const { data: players } = await db.from("players").select("id,pseudo").in("id", ids);
      const pseudoById = new Map((players ?? []).map((p: any) => [p.id, p.pseudo]));
      let currentQuestion: any = null;
      let answered = false;
      let answeredPlayers = 0;
      if (game.status === "playing") {
        const qid = Number(game.question_ids?.[game.current_question]);
        const { data: q } = await db.from("questions")
          .select("id,category,question,options,explanation,difficulty")
          .eq("id", qid).single();
        if (q) currentQuestion = (await translatedQuestions([q], game.language))[0];
        const { count } = await db.from("game_answers").select("id", { count: "exact", head: true })
          .eq("game_id", roomId).eq("question_index", game.current_question);
        answeredPlayers = count ?? 0;
        const { data: myAnswer } = await db.from("game_answers").select("id")
          .eq("game_id", roomId).eq("player_id", playerId).eq("question_index", game.current_question).maybeSingle();
        answered = !!myAnswer;
      }
      return json({
        room: { id: game.id, code: game.code, host_id: game.host_id, status: game.status, current_question: game.current_question, question_count: game.question_ids?.length ?? 0, question_started_at: game.question_started_at },
        players: (memberships ?? []).map((m: any) => ({ player_id: m.player_id, pseudo: pseudoById.get(m.player_id) ?? "Player", score: m.score ?? 0 })),
        currentQuestion, answered, answeredPlayers,
      });
    }

    if (action === "answer_room") {
      const { data, error } = await db.rpc("nexora_record_game_answer", {
        p_game_id: body.roomId, p_player_id: playerId, p_answer_index: Number(body.answerIndex),
      });
      if (error) throw error;
      return json({ result: data });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erreur interne." }, 400);
  }
});
