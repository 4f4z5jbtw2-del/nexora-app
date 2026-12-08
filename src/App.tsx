import { useEffect, useMemo, useState } from "react";
import { Award, BookOpen, Check, ChevronRight, Crown, Gamepad2, Globe2, LogOut, Medal, RefreshCw, Shield, Swords, Trophy, UserPlus, Users, X } from "lucide-react";
import { isSupabaseConfigured, pseudoToEmail, requireSupabase } from "./lib/supabase";

type Tab = "solo" | "multi" | "ranking" | "pass";
type Language = "fr" | "es" | "en";
type Difficulty = "easy" | "medium" | "hard" | "expert";
type Question = { id: string; prompt: string; options: string[]; position: number };
type AnswerResult = { is_correct: boolean; correct_index: number; explanation: string; points_awarded: number; total_points: number; finished: boolean };
const DIFFICULTIES: {id:Difficulty; label:string; points:number}[] = [
  {id:"easy",label:"Fácil",points:100},{id:"medium",label:"Medio",points:150},
  {id:"hard",label:"Difícil",points:200},{id:"expert",label:"Experto",points:300}
];
const PASS_LEVELS = [0,2500,6000,10000,16000,24000,35000,50000,70000,95000,125000];
const COPY = {
  es:{tag:"APRENDE DE TODO",welcome:"Tu conocimiento es tu ventaja.",login:"Entrar",register:"Crear cuenta",pseudo:"Pseudónimo",password:"Contraseña",solo:"Solo",multi:"Multijugador",ranking:"Clasificación",pass:"Pase de batalla",play:"Empezar partida",category:"Categoría",all:"Todas las categorías",language:"Idioma",difficulty:"Dificultad",answer:"Validar respuesta",next:"Siguiente pregunta",finish:"Terminar",correct:"¡Respuesta correcta!",wrong:"No es correcto",explain:"Explicación",points:"Puntos",logout:"Cerrar sesión",room:"Código de sala",create:"Crear sala",join:"Unirse",start:"Iniciar partida",refresh:"Actualizar sala",players:"Jugadores",waiting:"Esperando al anfitrión",config:"Configura tu partida",noConfig:"La conexión con Supabase todavía no está configurada."},
  fr:{tag:"APPRENDS DE TOUT",welcome:"Ta connaissance est ton avantage.",login:"Connexion",register:"Créer un compte",pseudo:"Pseudonyme",password:"Mot de passe",solo:"Solo",multi:"Multijoueur",ranking:"Classement",pass:"Passe de combat",play:"Lancer une partie",category:"Catégorie",all:"Toutes les catégories",language:"Langue",difficulty:"Difficulté",answer:"Valider la réponse",next:"Question suivante",finish:"Terminer",correct:"Bonne réponse !",wrong:"Ce n'est pas correct",explain:"Explication",points:"Points",logout:"Déconnexion",room:"Code de salle",create:"Créer une salle",join:"Rejoindre",start:"Lancer la partie",refresh:"Actualiser",players:"Joueurs",waiting:"En attente de l'hôte",config:"Configure ta partie",noConfig:"La connexion Supabase n'est pas encore configurée."},
  en:{tag:"LEARN EVERYTHING",welcome:"Knowledge is your advantage.",login:"Log in",register:"Create account",pseudo:"Username",password:"Password",solo:"Solo",multi:"Multiplayer",ranking:"Leaderboard",pass:"Battle pass",play:"Start game",category:"Category",all:"All categories",language:"Language",difficulty:"Difficulty",answer:"Submit answer",next:"Next question",finish:"Finish",correct:"Correct answer!",wrong:"Not quite",explain:"Explanation",points:"Points",logout:"Log out",room:"Room code",create:"Create room",join:"Join room",start:"Start game",refresh:"Refresh room",players:"Players",waiting:"Waiting for the host",config:"Configure your game",noConfig:"Supabase connection is not configured yet."}
};

export default function App() {
  const [session,setSession] = useState<any>(null);
  const [profile,setProfile] = useState<any>(null);
  const [pseudo,setPseudo] = useState("");
  const [password,setPassword] = useState("");
  const [register,setRegister] = useState(false);
  const [tab,setTab] = useState<Tab>("solo");
  const [language,setLanguage] = useState<Language>("fr");
  const [difficulty,setDifficulty] = useState<Difficulty>("easy");
  const [category,setCategory] = useState("");
  const [categories,setCategories] = useState<any[]>([]);
  const [ranking,setRanking] = useState<any[]>([]);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [questions,setQuestions] = useState<Question[]>([]);
  const [sessionId,setSessionId] = useState<string|null>(null);
  const [questionIndex,setQuestionIndex] = useState(0);
  const [selected,setSelected] = useState<number|null>(null);
  const [answerResult,setAnswerResult] = useState<AnswerResult|null>(null);
  const [roomCode,setRoomCode] = useState("");
  const [room,setRoom] = useState<any>(null);
  const [roomState,setRoomState] = useState<any>(null);
  const [roomAnswer,setRoomAnswer] = useState<number|null>(null);
  const t = COPY[language];

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = requireSupabase();
    client.auth.getSession().then(({data}) => setSession(data.session));
    const {data:{subscription}} = client.auth.onAuthStateChange((_event,next) => setSession(next));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !isSupabaseConfigured) { setProfile(null); return; }
    const load = async () => {
      const client = requireSupabase();
      const [{data:p},{data:c}] = await Promise.all([
        client.from("profiles").select("id,pseudo,total_points").eq("id",session.user.id).maybeSingle(),
        client.from("categories").select("id,slug,name_es,name_fr,name_en").eq("is_active",true).order("sort_order")
      ]);
      setProfile(p); setCategories(c || []);
      const {data:r} = await client.from("leaderboard").select("pseudo,total_points").limit(50);
      setRanking(r || []);
    };
    load().catch(e=>setError(e.message));
  },[session]);

  const currentQuestion = questions[questionIndex];
  const nextLevel = useMemo(() => PASS_LEVELS.find(v=>v>(profile?.total_points||0)) ?? PASS_LEVELS[PASS_LEVELS.length-1], [profile]);
  const level = useMemo(() => PASS_LEVELS.filter(v=>(profile?.total_points||0)>=v).length, [profile]);
  const progress = Math.min(100,Math.round(((profile?.total_points||0)/(nextLevel||1))*100));

  async function authenticate(e:React.FormEvent) {
    e.preventDefault(); setError(""); setNotice(""); setBusy(true);
    try {
      const client=requireSupabase(); const email=pseudoToEmail(pseudo);
      if(register) {
        const {error:e1}=await client.auth.signUp({email,password,options:{data:{pseudo:pseudo.trim()}}});
        if(e1) throw e1;
        setNotice("Compte créé. Si la confirmation par e-mail est activée dans Supabase, désactive-la pour utiliser les pseudonymes NEXORA.");
      } else {
        const {error:e1}=await client.auth.signInWithPassword({email,password});
        if(e1) throw e1;
      }
    } catch(e:any) { setError(e.message||"Une erreur est survenue."); }
    finally { setBusy(false); }
  }

  async function startSolo() {
    setError(""); setNotice(""); setBusy(true);
    try {
      const {data,error:e}=await requireSupabase().rpc("start_solo_session",{p_language:language,p_difficulty:difficulty,p_category_slug:category||null});
      if(e) throw e;
      setSessionId(data.session_id); setQuestions(data.questions||[]); setQuestionIndex(0); setSelected(null); setAnswerResult(null);
      if(!data.questions?.length) throw new Error("Aucune question disponible pour ces critères.");
    } catch(e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function submitSolo() {
    if(selected===null||!sessionId||!currentQuestion) return;
    setBusy(true); setError("");
    try {
      const {data,error:e}=await requireSupabase().rpc("submit_solo_answer",{p_session_id:sessionId,p_question_id:currentQuestion.id,p_selected_index:selected});
      if(e) throw e;
      setAnswerResult(data as AnswerResult);
      setProfile((p:any)=>p?{...p,total_points:data.total_points}:p);
    } catch(e:any) { setError(e.message); }
    finally { setBusy(false); }
  }

  function nextSolo() {
    if(questionIndex+1>=questions.length) { setQuestions([]); setSessionId(null); setNotice("Partie terminée. Tes points ont été enregistrés."); return; }
    setQuestionIndex(v=>v+1); setSelected(null); setAnswerResult(null);
  }

  async function createRoom() {
    setBusy(true); setError("");
    try { const {data,error:e}=await requireSupabase().rpc("create_room",{p_language:language,p_difficulty:difficulty,p_max_players:5}); if(e) throw e; setRoom(data); setRoomCode(data.code); await refreshRoom(data.id); }
    catch(e:any){setError(e.message);} finally{setBusy(false);}
  }
  async function joinRoom() {
    setBusy(true); setError("");
    try { const {data,error:e}=await requireSupabase().rpc("join_room",{p_code:roomCode.trim().toUpperCase()}); if(e) throw e; setRoom(data); await refreshRoom(data.id); }
    catch(e:any){setError(e.message);} finally{setBusy(false);}
  }
  async function refreshRoom(id=room?.id) {
    if(!id) return;
    try { const {data,error:e}=await requireSupabase().rpc("get_room_state",{p_room_id:id}); if(e) throw e; setRoomState(data); }
    catch(e:any){setError(e.message);}
  }
  async function startRoom() {
    if(!room?.id) return; setBusy(true);
    try { const {error:e}=await requireSupabase().rpc("start_room",{p_room_id:room.id}); if(e) throw e; await refreshRoom(); }
    catch(e:any){setError(e.message);} finally{setBusy(false);}
  }
  async function answerRoom() {
    if(!room?.id||roomAnswer===null||!roomState?.current_question) return; setBusy(true);
    try { const {error:e}=await requireSupabase().rpc("submit_room_answer",{p_room_id:room.id,p_question_id:roomState.current_question.id,p_selected_index:roomAnswer}); if(e) throw e; setRoomAnswer(null); await refreshRoom(); }
    catch(e:any){setError(e.message);} finally{setBusy(false);}
  }

  useEffect(()=>{
    if(!room?.id||!isSupabaseConfigured) return;
    const client=requireSupabase();
    const channel=client.channel("nexora-room-"+room.id)
      .on("postgres_changes",{event:"*",schema:"public",table:"room_players",filter:"room_id=eq."+room.id},()=>refreshRoom(room.id))
      .on("postgres_changes",{event:"*",schema:"public",table:"room_answers",filter:"room_id=eq."+room.id},()=>refreshRoom(room.id))
      .on("postgres_changes",{event:"*",schema:"public",table:"rooms",filter:"id=eq."+room.id},()=>refreshRoom(room.id))
      .subscribe();
    const timer=window.setInterval(()=>refreshRoom(room.id),4000);
    return ()=>{window.clearInterval(timer); client.removeChannel(channel);};
  },[room?.id]);

  async function advanceRoom() {
    if(!room?.id) return;
    const {error:e}=await requireSupabase().rpc("advance_room",{p_room_id:room.id});
    if(e) setError(e.message); else await refreshRoom();
  }

  if(!isSupabaseConfigured) return <main className="setup-screen"><div className="brand-mark">N</div><p className="eyebrow">NEXORA · SETUP</p><h1>La plateforme prend forme.</h1><p className="muted">{t.noConfig}</p><div className="setup-card"><b>Variables nécessaires</b><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_ANON_KEY</code><p>Ajoute-les dans les variables d'environnement de ton hébergement. Ne publie jamais la clé service_role.</p></div></main>;

  if(!session) return <main className="auth-screen"><section className="auth-card"><div className="brand-mark">N</div><p className="eyebrow">NEXORA · {t.tag}</p><h1>{t.welcome}</h1><form onSubmit={authenticate}><label>{t.pseudo}<input value={pseudo} onChange={e=>setPseudo(e.target.value)} minLength={3} maxLength={24} autoComplete="username" required /></label><label>{t.password}<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} autoComplete={register?"new-password":"current-password"} required /></label><button className="primary full" disabled={busy}>{busy?"…":register?t.register:t.login}</button></form><button className="text-button" onClick={()=>setRegister(!register)}>{register?"Ya tengo una cuenta":"Crear una cuenta nueva"}</button><p className="tiny muted">Contraseña de al menos 8 caracteres. No uses una contraseña que utilices en otros servicios.</p>{error&&<p className="error">{error}</p>}{notice&&<p className="notice">{notice}</p>}</section></main>;

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand"><div className="brand-mark small">N</div><div><b>NEXORA</b><small>APPREND DE TOUT</small></div></div>
      <nav>{([{id:"solo",icon:BookOpen,label:t.solo},{id:"multi",icon:Swords,label:t.multi},{id:"ranking",icon:Trophy,label:t.ranking},{id:"pass",icon:Medal,label:t.pass}] as const).map(item=><button key={item.id} className={tab===item.id?"nav-item active":"nav-item"} onClick={()=>setTab(item.id)}><item.icon size={18}/>{item.label}</button>)}</nav>
      <div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{(profile?.pseudo||pseudo||"N").slice(0,1).toUpperCase()}</div><div><b>{profile?.pseudo||pseudo}</b><small>{profile?.total_points||0} XP</small></div></div><button className="logout" onClick={()=>requireSupabase().auth.signOut()}><LogOut size={16}/>{t.logout}</button></div>
    </aside>
    <main className="main-content"><header className="topbar"><div><p className="eyebrow">NEXORA / {tab.toUpperCase()}</p><h2>{tab==="solo"?t.solo:tab==="multi"?t.multi:tab==="ranking"?t.ranking:t.pass}</h2></div><div className="top-actions"><select aria-label="Langue" value={language} onChange={e=>setLanguage(e.target.value as Language)}><option value="fr">FR</option><option value="es">ES</option><option value="en">EN</option></select><div className="points-pill"><Crown size={16}/>{profile?.total_points||0} XP</div></div></header>
      {error&&<div className="alert error-box"><X size={16}/>{error}<button onClick={()=>setError("")}>×</button></div>}{notice&&<div className="alert success-box"><Check size={16}/>{notice}<button onClick={()=>setNotice("")}>×</button></div>}
      {tab==="solo"&&<section className="content-grid"><div className="hero-panel"><div className="hero-copy"><span className="tag">NEXORA LEARNING ARENA</span><h1>Apprends.<br/><em>Progresse.</em><br/>Dépasse-toi.</h1><p>Des milliers de connaissances à explorer. Chaque bonne réponse te rapproche du niveau suivant.</p></div><div className="hero-symbol"><Shield size={118}/><span>N</span></div></div>
        {!questions.length?<div className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">MODE SOLO</p><h3>{t.config}</h3></div><BookOpen/></div><div className="form-grid"><label>{t.language}<select value={language} onChange={e=>setLanguage(e.target.value as Language)}><option value="fr">Français</option><option value="es">Español</option><option value="en">English</option></select></label><label>{t.difficulty}<select value={difficulty} onChange={e=>setDifficulty(e.target.value as Difficulty)}>{DIFFICULTIES.map(d=><option value={d.id} key={d.id}>{d.label} · {d.points} XP</option>)}</select></label><label className="wide">{t.category}<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">{t.all}</option>{categories.map(c=><option value={c.slug} key={c.id}>{language==="fr"?c.name_fr:language==="en"?c.name_en:c.name_es}</option>)}</select></label></div><button className="primary" onClick={startSolo} disabled={busy}>{busy?"…":t.play}<ChevronRight size={18}/></button><p className="tiny muted">15 secondes par question · Jusqu'à 10 questions · Points sauvegardés automatiquement</p></div>
        :<div className="panel quiz-panel"><div className="quiz-meta"><span>QUESTION {questionIndex+1}/{questions.length}</span><span>{DIFFICULTIES.find(d=>d.id===difficulty)?.label}</span></div><div className="progress-track"><div style={{width:`${((questionIndex+1)/questions.length)*100}%`}}/></div><h2>{currentQuestion?.prompt}</h2><div className="answers">{currentQuestion?.options.map((option,i)=><button key={i} disabled={!!answerResult} className={selected===i?"answer-option selected":"answer-option"} onClick={()=>setSelected(i)}><span>{String.fromCharCode(65+i)}</span>{option}{selected===i&&<Check size={18}/>}</button>)}</div>{answerResult?<div className={answerResult.is_correct?"result correct":"result incorrect"}><b>{answerResult.is_correct?t.correct:t.wrong}</b><p>{t.explain}: {answerResult.explanation}</p><strong>+{answerResult.points_awarded} XP</strong><button className="primary" onClick={nextSolo}>{questionIndex+1===questions.length?t.finish:t.next}<ChevronRight size={18}/></button></div>:<button className="primary" disabled={selected===null||busy} onClick={submitSolo}>{t.answer}<ChevronRight size={18}/></button>}</div>}
      </section>}
      {tab==="multi"&&<section className="panel"><div className="panel-heading"><div><p className="eyebrow">PLAY TOGETHER</p><h3>Multijoueur · 2 à 5 joueurs</h3></div><Users/></div>{!room?<div className="multi-actions"><div className="room-action"><h4>Créer une salle</h4><p>Crée une partie privée et partage son code.</p><button className="primary" onClick={createRoom} disabled={busy}>{t.create}</button></div><div className="room-action"><h4>Rejoindre une salle</h4><p>Entre le code communiqué par l'hôte.</p><input value={roomCode} onChange={e=>setRoomCode(e.target.value.toUpperCase())} placeholder="EX: A8K2QZ" maxLength={8}/><button className="secondary" onClick={joinRoom} disabled={busy||roomCode.length<4}>{t.join}</button></div></div>:<div className="room-board"><div className="room-code"><span>CODE DE SALLE</span><b>{room.code||roomCode}</b></div><button className="secondary" onClick={()=>refreshRoom()}><RefreshCw size={16}/>{t.refresh}</button><h4>{t.players}</h4>{(roomState?.players||[]).map((p:any)=><div className="player-row" key={p.user_id}><span>{p.pseudo}</span><b>{p.score||0} XP</b></div>)}{roomState?.status==="waiting"&&room.host_id===session.user.id&&<button className="primary" onClick={startRoom}>{t.start}</button>}{roomState?.status==="waiting"&&<p className="muted">{t.waiting}</p>}{roomState?.status==="running"&&<div className="room-question"><p className="eyebrow">QUESTION {roomState.question_index}/10</p><h3>{roomState.current_question?.prompt}</h3>{roomState.current_question?.options?.map((o:string,i:number)=><button key={i} className={roomAnswer===i?"answer-option selected":"answer-option"} onClick={()=>setRoomAnswer(i)}>{o}</button>)}<button className="primary" onClick={answerRoom} disabled={roomAnswer===null}>{t.answer}</button>{room.host_id===session.user.id&&<button className="secondary" onClick={advanceRoom}>{t.next}</button>}</div>}{roomState?.status==="finished"&&<h3>Partie terminée !</h3>}</div>}</section>}
      {tab==="ranking"&&<section className="panel"><div className="panel-heading"><div><p className="eyebrow">GLOBAL RANKING</p><h3>Les meilleurs joueurs</h3></div><Trophy/></div><div className="ranking-list">{ranking.map((p,i)=><div className="rank-row" key={p.pseudo}><span className="rank-number">{i+1}</span><div className="avatar">{p.pseudo.slice(0,1).toUpperCase()}</div><b>{p.pseudo}</b><strong>{p.total_points} XP</strong></div>)}{!ranking.length&&<p className="muted">Le classement apparaîtra dès que des joueurs auront gagné des points.</p>}</div></section>}
      {tab==="pass"&&<section className="panel pass-panel"><div className="panel-heading"><div><p className="eyebrow">SEASON PROGRESSION</p><h3>Passe de bataille</h3></div><Award/></div><div className="pass-summary"><div className="pass-level"><Crown size={28}/><span>NIVEAU {level}</span></div><div><b>{profile?.total_points||0} XP</b><p className="muted">Prochain palier : {nextLevel.toLocaleString("fr-FR")} XP</p></div></div><div className="progress-track large"><div style={{width:progress+"%"}}/></div><div className="levels">{PASS_LEVELS.map((points,i)=><div className={(profile?.total_points||0)>=points?"level reached":"level"} key={points}><span>{i+1}</span><b>{points.toLocaleString("fr-FR")} XP</b></div>)}</div><p className="tiny muted">Les récompenses cosmétiques et les personnages personnalisables arriveront dans une prochaine saison.</p></section>}
      <footer className="footer">NEXORA APP · NEXORA APPREND DE TOUT · BUILD 0.1</footer>
    </main>
  </div>;
}