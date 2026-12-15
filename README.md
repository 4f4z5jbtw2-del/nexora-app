# NEXORA

**NEXORA apprend de tout.** Application web de quiz multijoueur, en React + TypeScript + Vite, avec Supabase.

## Architecture
- Frontend React/Vite, responsive mobile et ordinateur.
- Supabase Auth pour les sessions.
- Deux Edge Functions : nexora-auth (connexion pseudo/mot de passe) et nexora-api (opérations du jeu).
- PostgreSQL conserve les joueurs, questions, traductions, scores, parties et éléments de progression existants.
- Vercel pour héberger le frontend et connecter un domaine personnalisé.

## Important : base de données existante
Le projet Supabase existant contient déjà des joueurs, des identifiants bcrypt, 192 questions, 192 traductions françaises, des catégories, des parties et des éléments cosmétiques. La migration database/nexora_complete.sql est additive : elle ne supprime pas les tables ni les questions. Elle ajoute le lien entre le compte Auth et le joueur, les sessions Solo, les fonctions de score et les restrictions d'accès nécessaires.

La migration SQL additive a été appliquée au projet Supabase existant et vérifiée : les 192 questions, 192 traductions, 3 joueurs et les tables d'origine sont toujours présents. Les Edge Functions ne sont pas encore déployées ; le frontend ne fonctionnera pas tant que les deux fonctions ne seront pas déployées. Le code du navigateur ne contient jamais la clé service_role.

## Déploiement Supabase
1. Vérifie que le projet sélectionné est Quiz Arena (référence aouvxycypbeuhupkmuoi).
2. Ouvre database/nexora_complete.sql, relis-le, puis exécute-le dans le SQL Editor. Il ne contient aucun DROP TABLE ni suppression de données.
3. Déploie supabase/functions/nexora-auth/index.ts avec le nom nexora-auth et Verify JWT désactivé (cette fonction doit permettre la première connexion).
4. Déploie supabase/functions/nexora-api/index.ts avec le nom nexora-api et Verify JWT activé.
5. Les fonctions utilisent les variables natives SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY. Ne mets jamais la clé service_role dans Vite, GitHub ou Vercel.
6. Active le fournisseur Email dans Supabase Auth. Les comptes sont créés par la fonction avec une adresse interne non destinée à recevoir des e-mails ; aucun e-mail réel n'est demandé.

La fonction de connexion valide d'abord le mot de passe bcrypt déjà stocké dans nexora_credentials, puis crée ou synchronise l'identité Supabase Auth. Les joueurs existants gardent leur pseudo et leurs points.

## Développement local
1. Installe Node.js LTS.
2. Copie .env.example vers .env.
3. Renseigne VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.
4. Exécute npm install puis npm run dev.

## Déploiement Vercel
- Framework : Vite
- Build command : npm run build
- Output directory : dist
- Variables : VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY

Après le premier déploiement, connecte ton domaine dans Vercel → Settings → Domains et suis les réglages DNS fournis.

## Fonctionnalités présentes
- Connexion et création de compte par pseudonyme + mot de passe.
- Mode Solo : 10 questions maximum, 15 secondes par question, correction et points enregistrés côté serveur.
- Multijoueur privé : code de salle, 2 à 5 joueurs, hôte, chronomètre de 15 secondes, réponses uniques et score synchronisé.
- Classement global.
- Passe de combat avec les paliers 0, 2 500, 6 000, 10 000, 16 000, 24 000, 35 000, 50 000, 70 000, 95 000 et 125 000 XP.
- Interface en français, espagnol et anglais.

## État du contenu
La base existante contient actuellement 192 questions de difficulté medium, et les traductions présentes sont en français. L'interface affiche donc les niveaux qui disposent réellement de questions ; les autres niveaux restent désactivés jusqu'à l'ajout de contenu validé. Pour l'instant, les questions sont montrées en français même si l'on choisit une autre langue d'interface. Les traductions anglaises et espagnoles doivent être ajoutées avant d'annoncer un catalogue de questions trilingue complet.

## Sécurité
- service_role uniquement dans l'environnement des Edge Functions.
- Le navigateur ne lit pas les réponses correctes ni les tables de credentials.
- Les RPC historiques qui acceptent un identifiant de joueur fourni par le client sont réservées au rôle serveur par la migration.
- Les mots de passe sont vérifiés par la fonction existante avec bcrypt ; ils ne sont jamais stockés en clair.
