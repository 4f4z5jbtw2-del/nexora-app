import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Award, BookOpen, Check, ChevronRight, Crown, Gamepad2, Globe2, LogOut,
  Medal, RefreshCw, Shield, Swords, Trophy, Users, X, Clock3, Copy,
} from "lucide-react";
import { callApi, callAuth, isSupabaseConfigured, requireSupabase } from "./lib/supabase";

type Tab = "solo" | "multi" | "ranking" | "pass";
type Language = "fr" | "es" | "en";
type Difficulty = "easy" | "medium" | "hard" | "expert";
type Question = { id: number; prompt: string; options: string[]; position: number; explanation?: string };
type Category = { slug: string; label: string; count: number };
type AnswerResult = { is_correct: boolean; timed_out?: boolean; points_awarded: number; total_points: number; finished: boolean; explanation: string; correct_index: number };
type RoomState = {
  room: { id: string; code: string; host_id: string; status: string; current_question: number; question_count: number; question_started_at: string | null };
  players: { player_id: string; pseudo: string; score: number }[];
  currentQuestion: Question | null;
  answered: boolean;
  answeredPlayers: number;
};
const PASS_LEVELS = [0,2500,6000,10000,16000,24000,35000,50000,70000,95000,125000];
const DIFFICULTIES: { id: Difficulty; label: Record<Language,string> }[] = [
  { id: "easy", label: { fr: "Facile", es: "Fácil", en: "Easy" } },
  { id: "medium", label: { fr: "Moyen", es: "Medio", en: "Medium" } },
  { id: "hard", label: { fr: "Difficile", es: "Difícil", en: "Hard" } },
  { id: "expert", label: { fr: "Expert", es: "Experto", en: "Expert" } },
];
const TEXT: Record<Language, Record<string,string>> = {
  fr: {
    tagline:"APPRENDS DE TOUT",welcome:"Le savoir devient ton avantage.",login:"Connexion",register:"Créer un compte",
    pseudo:"Pseudonyme",password:"Mot de passe",solo:"Solo",multi:"Multijoueur",ranking:"Classement",
    pass:"Passe de combat",play:"Lancer une partie",category:"Catégorie",all:"Toutes les catégories",
    language:"Langue",difficulty:"Difficulté",answer:"Valider",next:"Question suivante",finish:"Terminer",
    correct:"Bonne réponse !",wrong:"Pas cette fois",explain:"Explication",points:"Points",logout:"Déconnexion",
    room:"Code de salle",create:"Créer une salle",join:"Rejoindre",start:"Lancer la partie",
    refresh:"Actualiser",players:"Joueurs",waiting:"En attente du lancement par l'hôte",
    settings:"Configure ta partie",available:"questions disponibles",noQuestions:"Aucune question à ce niveau pour le moment.",
    time:"Temps restant",question:"Question",copy:"Copier le code",soloDone:"Partie terminée. Tes points sont enregistrés.",
    fallback:"Les questions de cette banque sont actuellement en français. L'interface peut changer de langue.",
    minPlayers:"Il faut au moins deux joueurs pour commencer.",battle:"Progression du passe de combat",
    noConfig:"La connexion Supabase n'est pas encore configurée.",
  },
  es: {
    tagline:"APRENDE DE TODO",welcome:"El conocimiento es tu ventaja.",login:"Entrar",register:"Crear cuenta",
    pseudo:"Pseudónimo",password:"Contraseña",solo:"Solo",multi:"Multijugador",ranking:"Clasificación",
    pass:"Pase de batalla",play:"Empezar partida",category:"Categoría",all:"Todas las categorías",
    language:"Idioma",difficulty:"Dificultad",answer:"Validar respuesta",next:"Siguiente pregunta",finish:"Terminar",
    correct:"¡Respuesta correcta!",wrong:"No es correcto",explain:"Explicación",points:"Puntos",logout:"Cerrar sesión",
    room:"Código de sala",create:"Crear sala",join:"Unirse",start:"Iniciar partida",
    refresh:"Actualizar",players:"Jugadores",waiting:"Esperando a que el anfitrión empiece",
    settings:"Configura tu partida",available:"preguntas disponibles",noQuestions:"Todavía no hay preguntas para este nivel.",
    time:"Tiempo restante",question:"Pregunta",copy:"Copiar código",soloDone:"Partida terminada. Tus puntos están guardados.",
    fallback:"Por ahora, el banco de preguntas está en francés. La interfaz sí puede cambiar de idioma.",
    minPlayers:"Se necesitan al menos dos jugadores para empezar.",battle:"Progreso del pase de batalla",
    noConfig:"La conexión con Supabase todavía no está configurada.",
  },
  en: {
    tagline:"LEARN EVERYTHING",welcome:"Knowledge is your advantage.",login:"Log in",register:"Create account",
    pseudo:"Username",password:"Password",solo:"Solo",multi:"Multiplayer",ranking:"Leaderboard",
    pass:"Battle pass",play:"Start game",category:"Category",all:"All categories",
    language:"Language",difficulty:"Difficulty",answer:"Submit answer",next:"Next question",finish:"Finish",
    correct:"Correct answer!",wrong:"Not quite",explain:"Explanation",points:"Points",logout:"Log out",
    room:"Room code",create:"Create room",join:"Join",start:"Start game",
    refresh:"Refresh",players:"Players",waiting:"Waiting for the host to start",
    settings:"Configure your game",available:"questions available",noQuestions:"No questions at this level yet.",
    time:"Time left",question:"Question",copy:"Copy room code",soloDone:"Game finished. Your points are saved.",
    fallback:"The current question bank is in French. The interface itself can change language.",
    minPlayers:"At least two players are needed to start.",battle:"Battle pass progress",
    noConfig:"Supabase connection is not configured yet.",
  },
};

export default function App() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [pseudo, setPseudo] = useState("");
  const [password, setPassword] = useState("");
  const [register, setRegister] = useState(false);
  const [tab, setTab] = useState<Tab>("solo");
  const [language, setLanguage] = useState<Language>("fr");
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [difficultyCounts, setDifficultyCounts] = useState<Record<string,number>>({});
  const [ranking, setRanking] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [runId, setRunId] = useState<string|null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<number|null>(null);
  const [answerResult, setAnswerResult] = useState<AnswerResult|null>(null);
  const [remaining, setRemaining] = useState(15);
  const [roomCode, setRoomCode] = useState("");
  const [room, setRoom] = useState<any>(null);
  const [roomState, setRoomState] = useState<RoomState|null>(null);
  const [roomAnswer, setRoomAnswer] = useState<number|null>(null);
  const t = TEXT[language];
  const currentQuestion = questions[questionIndex];
  const totalPoints = Math.max(profile?.total_points ?? 0, profile?.total_score ?? 0);
  const level = Math.max(1, PASS_LEVELS.filter((v) => totalPoints >= v).length);
  const nextLevel = PASS_LEVELS.find((v) => v > totalPoints) ?? PASS_LEVELS[PASS_LEVELS.length - 1];
  const progress = Math.min(100, Math.round((totalPoints / Math.max(nextLevel,1)) * 100));

  const loadProfile = useCallback(async () => {
    const result = await callApi<{player:any}>({ action: "profile" });
    setProfile(result.player);
  }, []);

  const loadCatalog = useCallback(async () => {
    const result = await callApi<any>({ action: "catalog" });
    setCategories(result.categories ?? []);
    setDifficultyCounts(result.difficultyCounts ?? {});
  }, []);

  const loadRanking = useCallback(async () => {
    const result = await callApi<any>({ action: "leaderboard" });
    setRanking(result.ranking ?? []);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = requireSupabase();
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setProfile(null); return; }
    Promise.all([loadProfile(), loadCatalog(), loadRanking()])
      .catch((e:any) => setError(e.message));
  }, [session, loadProfile, loadCatalog, loadRanking]);

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      const result = await callAuth({ pseudo, password, mode: register ? "register" : "login" });
      const { error: signInError } = await requireSupabase().auth.signInWithPassword({
        email: result.email, password,
      });
      if (signInError) throw signInError;
      setPseudo(result.pseudo);
    } catch (e:any) {
      setError(e.message || "Une erreur est survenue.");
    } finally { setBusy(false); }
  }

  async function startSolo() {
    setError(""); setNotice(""); setBusy(true);
    try {
      const result = await callApi<any>({
        action: "start_solo", language, difficulty, category: category || null,
      });
      setRunId(result.runId);
      setQuestions(result.questions ?? []);
      setQuestionIndex(0); setSelected(null); setAnswerResult(null); setRemaining(15);
      if (result.fallback) setNotice(t.fallback);
      if (!result.questions?.length) throw new Error(t.noQuestions);
    } catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  const submitSolo = useCallback(async (answerIndex: number) => {
    if (!runId || !currentQuestion || answerResult || busy) return;
    setBusy(true); setError("");
    try {
      const result = await callApi<any>({
        action: "answer_solo", runId, questionId: currentQuestion.id, answerIndex,
      });
      setAnswerResult(result.result);
      setProfile((p:any) => p ? { ...p, total_points: result.result.total_points, total_score: result.result.total_points } : p);
    } catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }, [runId, currentQuestion, answerResult, busy]);

  useEffect(() => {
    if (!runId || !currentQuestion || answerResult) return;
    const timer = window.setInterval(() => {
      setRemaining((value) => {
        if (value <= 1) {
          window.clearInterval(timer);
          void submitSolo(-1);
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runId, questionIndex, answerResult, submitSolo, currentQuestion]);

  function nextSolo() {
    if (questionIndex + 1 >= questions.length) {
      setQuestions([]); setRunId(null); setAnswerResult(null); setQuestionIndex(0);
      setNotice(t.soloDone); void loadProfile(); void loadRanking();
      return;
    }
    setQuestionIndex((v) => v + 1); setSelected(null); setAnswerResult(null); setRemaining(15);
  }

  async function createRoom() {
    setBusy(true); setError("");
    try {
      const result = await callApi<any>({
        action: "create_room", language, difficulty, category: category || null, maxPlayers: 5,
      });
      setRoom(result.room); setRoomCode(result.room.code);
      await refreshRoom(result.room.id);
    } catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function joinRoom() {
    setBusy(true); setError("");
    try {
      const result = await callApi<any>({ action: "join_room", code: roomCode.trim().toUpperCase() });
      setRoom(result.room); await refreshRoom(result.room.id);
    } catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function refreshRoom(id = room?.id) {
    if (!id) return;
    try {
      const result = await callApi<any>({ action: "room_state", roomId: id });
      setRoomState(result);
      if (result.room) setRoom((r:any) => ({ ...r, ...result.room }));
    } catch (e:any) { setError(e.message); }
  }

  useEffect(() => {
    if (!room?.id || tab !== "multi") return;
    void refreshRoom(room.id);
    const timer = window.setInterval(() => void refreshRoom(room.id), 1000);
    return () => window.clearInterval(timer);
  }, [room?.id, tab]);

  useEffect(() => {
    if (!roomState?.room?.question_started_at || roomState.room.status !== "playing" || roomState.answered) return;
    const start = new Date(roomState.room.question_started_at).getTime();
    const update = () => setRemaining(Math.max(0, 15 - Math.floor((Date.now() - start) / 1000)));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [roomState?.room?.question_started_at, roomState?.room?.status, roomState?.answered]);

  useEffect(() => {
    if (tab !== "multi" || !roomState || roomState.room.status !== "playing" || roomState.answered || remaining > 0) return;
    void answerRoom(-1);
  }, [remaining, tab, roomState?.room?.status, roomState?.answered]);

  async function startRoom() {
    if (!room?.id) return;
    setBusy(true); setError("");
    try { await callApi({ action: "start_room", roomId: room.id }); await refreshRoom(room.id); }
    catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function answerRoom(answerIndex: number) {
    if (!room?.id || roomState?.answered || busy) return;
    setBusy(true); setError("");
    try {
      await callApi({ action: "answer_room", roomId: room.id, answerIndex });
      setRoomAnswer(null); await refreshRoom(room.id);
      await loadProfile(); await loadRanking();
    } catch (e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function leaveRoom() {
    setRoom(null); setRoomState(null); setRoomAnswer(null); setRoomCode("");
    await loadProfile();
  }

  if (!isSupabaseConfigured) {
    return <main className="setup-screen"><div className="brand-mark">N</div><p className="eyebrow">NEXORA · SETUP</p><h1>La plateforme prend forme.</h1><p className="muted">{t.noConfig}</p><div className="setup-card"><b>Variables nécessaires</b><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_ANON_KEY</code><p>Utilise uniquement la clé publishable/anon. La service_role reste dans les Edge Functions.</p></div></main>;
  }

  if (!session) {
    return <main className="auth-screen"><section className="auth-card">
      <div className="brand-mark">N</div><p className="eyebrow">NEXORA · {t.tagline}</p><h1>{t.welcome}</h1>
      <form onSubmit={authenticate}>
        <label>{t.pseudo}<input value={pseudo} onChange={(e)=>setPseudo(e.target.value)} minLength={3} maxLength={20} autoComplete="username" required /></label>
        <label>{t.password}<input type="password" value={password} onChange={(e)=>setPassword(e.target.value)} minLength={8} maxLength={72} autoComplete={register?"new-password":"current-password"} required /></label>
        <button className="primary full" disabled={busy}>{busy?"…":register?t.register:t.login}</button>
      </form>
      <button className="text-button" onClick={()=>setRegister((v)=>!v)}>{register?"J'ai déjà un compte":"Créer un compte"}</button>
      <p className="tiny muted">3 à 20 caractères pour le pseudonyme. Mot de passe d'au moins 8 caractères. Garde-le en lieu sûr : la connexion se fait sans adresse e-mail.</p>
      {error&&<p className="error">{error}</p>}
    </section></main>;
  }

  const nav: {id:Tab; icon:any; label:string}[] = [
    {id:"solo",icon:BookOpen,label:t.solo},{id:"multi",icon:Swords,label:t.multi},
    {id:"ranking",icon:Trophy,label:t.ranking},{id:"pass",icon:Medal,label:t.pass},
  ];
  const selectedDifficultyCount = difficultyCounts[difficulty] ?? 0;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark small">N</div><div><b>NEXORA</b><small>APPRENDS DE TOUT</small></div></div>
      <nav>{nav.map((item)=>{const Icon=item.icon;return <button key={item.id} className={tab===item.id?"nav-item active":"nav-item"} onClick={()=>setTab(item.id)}><Icon size={18}/>{item.label}</button>;})}</nav>
      <div className="sidebar-bottom">
        <div className="user-mini"><div className="avatar">{(profile?.pseudo||"N").slice(0,1).toUpperCase()}</div><div><b>{profile?.pseudo||pseudo}</b><small>{totalPoints.toLocaleString("fr-FR")} XP</small></div></div>
        <button className="logout" onClick={()=>requireSupabase().auth.signOut()}><LogOut size={16}/>{t.logout}</button>
      </div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div><p className="eyebrow">NEXORA / {tab.toUpperCase()}</p><h2>{nav.find(n=>n.id===tab)?.label}</h2></div>
        <div className="top-actions"><select aria-label={t.language} value={language} onChange={(e)=>setLanguage(e.target.value as Language)}><option value="fr">FR</option><option value="es">ES</option><option value="en">EN</option></select><div className="points-pill"><Crown size={16}/>{totalPoints.toLocaleString("fr-FR")} XP</div></div>
      </header>
      {error&&<div className="alert error-box"><X size={16}/>{error}<button onClick={()=>setError("")}>×</button></div>}
      {notice&&<div className="alert success-box"><Check size={16}/>{notice}<button onClick={()=>setNotice("")}>×</button></div>}

      {tab==="solo"&&<section className="content-grid">
        <div className="hero-panel"><div className="hero-copy"><span className="tag">NEXORA · APPRENDS DE TOUT</span><h1>Découvre.<br/><em>Comprends.</em><br/>Deviens cultivé.</h1><p>Des faits étonnants, des découvertes et des connaissances venues de tous les domaines. Chaque partie t'apprend quelque chose.</p></div><div className="hero-symbol"><Shield size={118}/><span>N</span></div></div>
        {!questions.length?<div className="panel settings-panel">
          <div className="panel-heading"><div><p className="eyebrow">TON PARCOURS DE CULTURE GÉNÉRALE</p><h3>Un monde de connaissances, niveau après niveau</h3></div><BookOpen/></div>
          <p className="muted">Tous les thèmes sont mélangés dans chaque niveau : histoire, sciences, géographie, nature, inventions, arts, langues, espace, société, gastronomie et bien d'autres. Tu ne choisis pas une matière : tu explores tout.</p>
          <div className="form-grid">
            <label className="wide">{t.language}<select value={language} onChange={(e)=>setLanguage(e.target.value as Language)}><option value="fr">Français</option><option value="es">Español</option><option value="en">English</option></select></label>
          </div>
          <div className="learning-levels">
            {DIFFICULTIES.map((d,i)=><button key={d.id} className={difficulty===d.id?"learning-level selected":"learning-level"} onClick={()=>setDifficulty(d.id)} disabled={!(difficultyCounts[d.id]??0)}>
              <span className="level-number">0{i+1}</span><span className="level-copy"><b>{["Facile · Découverte","Moyen · Curiosité","Supérieur · Approfondissement","Expert · Maîtrise"][i]}</b><small>{["Les grandes découvertes et les faits étonnants pour construire tes bases.","Les mêmes grands domaines, avec davantage de détails et de liens.","Des connaissances plus précises, des nuances et des explications approfondies.","Des faits pointus et des questions exigeantes pour aller très loin."][i]}</small><small>{difficultyCounts[d.id]??0} {t.available}</small></span><ChevronRight size={18}/></button>)}
          </div>
          <div className="learning-note"><b>La règle NEXORA</b><p>On commence par découvrir un peu de tout. Puis on revient sur ces mêmes thèmes avec plus de profondeur. Le but n'est pas seulement de gagner des points : c'est d'apprendre réellement.</p></div>
          <button className="primary" onClick={startSolo} disabled={busy||selectedDifficultyCount===0}>{busy?"…":"Commencer le niveau "+DIFFICULTIES.find(d=>d.id===difficulty)?.label[language]}<ChevronRight size={18}/></button>
          <p className="tiny muted">Questions mélangées · 15 secondes par question · 10 questions par partie. Les niveaux sans questions publiées restent indisponibles pour le moment.</p>
        </div>:<div className="panel quiz-panel">
          <div className="quiz-meta"><span>{t.question.toUpperCase()} {questionIndex+1}/{questions.length}</span><span className="timer"><Clock3 size={15}/>{remaining}s</span></div>
          <div className="progress-track"><div style={{width:((questionIndex+1)/questions.length*100)+"%"}}/></div>
          <h2>{currentQuestion?.prompt}</h2>
          <div className="answers">{currentQuestion?.options?.map((option,i)=><button key={i} disabled={!!answerResult||busy} className={selected===i?"answer-option selected":"answer-option"} onClick={()=>setSelected(i)}><span>{String.fromCharCode(65+i)}</span>{option}{selected===i&&<Check size={18}/>}</button>)}</div>
          {answerResult?<div className={answerResult.is_correct?"result correct":"result incorrect"}><b>{answerResult.is_correct?t.correct:answerResult.timed_out?"Temps écoulé":t.wrong}</b><p>{t.explain}: {answerResult.explanation}</p><strong>+{answerResult.points_awarded} XP</strong><button className="primary" onClick={nextSolo}>{questionIndex+1===questions.length?t.finish:t.next}<ChevronRight size={18}/></button></div>:<button className="primary" disabled={selected===null||busy} onClick={()=>void submitSolo(selected!)}>{t.answer}<ChevronRight size={18}/></button>}
        </div>}
      </section>}

      {tab==="multi"&&<section className="panel">
        <div className="panel-heading"><div><p className="eyebrow">PLAY TOGETHER</p><h3>Multijoueur · 2 à 5 joueurs</h3></div><Users/></div>
        {!room?<><div className="form-grid room-settings">
          <label>{t.language}<select value={language} onChange={(e)=>setLanguage(e.target.value as Language)}><option value="fr">Français</option><option value="es">Español</option><option value="en">English</option></select></label>
          <label>{t.difficulty}<select value={difficulty} onChange={(e)=>setDifficulty(e.target.value as Difficulty)}>{DIFFICULTIES.map(d=><option key={d.id} value={d.id} disabled={!(difficultyCounts[d.id]??0)}>{d.label[language]}</option>)}</select></label>
          <label className="wide">{t.category}<select value={category} onChange={(e)=>setCategory(e.target.value)}><option value="">{t.all}</option>{categories.map(c=><option key={c.slug} value={c.slug}>{c.label}</option>)}</select></label>
        </div><div className="multi-actions">
          <div className="room-action"><h4>Créer une salle privée</h4><p>Crée une partie et partage le code à tes amis.</p><button className="primary" onClick={createRoom} disabled={busy||selectedDifficultyCount===0}>{busy?"…":t.create}</button></div>
          <div className="room-action"><h4>Rejoindre une salle</h4><p>Entre le code communiqué par l'hôte.</p><input value={roomCode} onChange={(e)=>setRoomCode(e.target.value.toUpperCase())} placeholder="A8K2QZ" maxLength={6}/><button className="secondary" onClick={joinRoom} disabled={busy||roomCode.length!==6}>{t.join}</button></div>
        </div></>:<div className="room-board">
          <div className="room-code"><span>CODE DE SALLE</span><b>{room.code||roomCode}</b><button className="secondary" onClick={()=>navigator.clipboard?.writeText(room.code||roomCode)}><Copy size={15}/>{t.copy}</button></div>
          <button className="secondary" onClick={()=>void refreshRoom()}><RefreshCw size={16}/>{t.refresh}</button>
          <h4>{t.players} ({roomState?.players.length??0}/5)</h4>
          {(roomState?.players??[]).map((p)=><div className="player-row" key={p.player_id}><span>{p.pseudo}{p.player_id===room.host_id?" · Hôte":""}</span><b>{p.score} XP</b></div>)}
          {roomState?.room.status==="waiting"&&room.host_id===profile?.id&&<button className="primary" onClick={startRoom} disabled={busy||(roomState?.players.length??0)<2}>{t.start}</button>}
          {roomState?.room.status==="waiting"&&<p className="muted">{t.waiting} · {t.minPlayers}</p>}
          {roomState?.room.status==="playing"&&roomState.currentQuestion&&<div className="room-question">
            <div className="quiz-meta"><span>{t.question.toUpperCase()} {roomState.room.current_question+1}/{roomState.room.question_count}</span><span className="timer"><Clock3 size={15}/>{remaining}s</span></div>
            <h3>{roomState.currentQuestion.prompt}</h3>
            {roomState.currentQuestion.options.map((o,i)=><button key={i} disabled={roomState.answered||busy} className={roomAnswer===i?"answer-option selected":"answer-option"} onClick={()=>setRoomAnswer(i)}>{o}</button>)}
            {roomState.answered?<p className="notice">Réponse enregistrée. En attente des autres joueurs… ({roomState.answeredPlayers}/{roomState.players.length})</p>:<button className="primary" disabled={roomAnswer===null||busy} onClick={()=>void answerRoom(roomAnswer!)}>{t.answer}</button>}
          </div>}
          {roomState?.room.status==="finished"&&<div className="result correct"><h3>Partie terminée !</h3><button className="primary" onClick={leaveRoom}>Retour au multijoueur</button></div>}
          <button className="text-button" onClick={leaveRoom}>Quitter la salle</button>
        </div>}
      </section>}

      {tab==="ranking"&&<section className="panel"><div className="panel-heading"><div><p className="eyebrow">GLOBAL RANKING</p><h3>Les meilleurs joueurs</h3></div><Trophy/></div><div className="ranking-list">{ranking.map((p,i)=><div className="rank-row" key={p.pseudo}><span className="rank-number">{i+1}</span><div className="avatar">{p.pseudo.slice(0,1).toUpperCase()}</div><b>{p.pseudo}</b><strong>{Number(p.total_points).toLocaleString("fr-FR")} XP</strong></div>)}{!ranking.length&&<p className="muted">Le classement apparaîtra dès que des joueurs auront gagné des points.</p>}</div></section>}

      {tab==="pass"&&<section className="panel pass-panel"><div className="panel-heading"><div><p className="eyebrow">SEASON PROGRESSION</p><h3>{t.battle}</h3></div><Award/></div><div className="pass-summary"><div className="pass-level"><Crown size={28}/><span>NIVEAU {level}</span></div><div><b>{totalPoints.toLocaleString("fr-FR")} XP</b><p className="muted">Prochain palier : {nextLevel.toLocaleString("fr-FR")} XP</p></div></div><div className="progress-track large"><div style={{width:progress+"%"}}/></div><div className="levels">{PASS_LEVELS.map((points,i)=><div className={totalPoints>=points?"level reached":"level"} key={points}><span>{i+1}</span><b>{points.toLocaleString("fr-FR")} XP</b></div>)}</div><p className="tiny muted">Les personnages 3D et les récompenses cosmétiques seront ajoutés à une prochaine étape.</p></section>}
      <footer className="footer">NEXORA · NEXORA APPREND DE TOUT</footer>
    </main>
  </div>;
}
