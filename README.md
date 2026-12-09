# Pronos Miss France 2027

Jeu de pronostics entre amis pour la soirée Miss France 2027 (samedi 12 décembre 2026, 21h10, TF1, Arena Futuroscope).
Pensé pour être joué sur téléphone.

## Lancer

Node 18 ou plus récent, aucune dépendance à installer.

```
node server.js
```

La console affiche l'adresse, le **code de partie** et le **mot de passe admin**.

Variables d'environnement facultatives :

| Variable | Rôle | Défaut |
|---|---|---|
| `PORT` | Port HTTP | `3000` |
| `GAME_CODE` | Code à donner aux joueurs | `COURONNE` |
| `ADMIN_PASSWORD` | Mot de passe de la page `/#/admin` | généré au 1er lancement |
| `STATE_DIR` | Dossier où est sauvegardé `state.json` | `data/` |

Pas de base de données : tout est en mémoire et sauvegardé dans `state.json`
(supprimer ce fichier remet la partie à zéro).

### Hébergement sur Render

Le disque d'un service Render est effacé à chaque redémarrage ou déploiement (et l'offre
gratuite se met en veille après ~15 min sans visite). Sans précaution, joueurs et votes
sont perdus et le mot de passe admin généré change.

1. **Environment** : définir `ADMIN_PASSWORD` (et `GAME_CODE`) pour un mot de passe fixe.
2. **Disks** (offre payante) : ajouter un disque monté sur `/var/data`, et définir `STATE_DIR=/var/data`.
   Sans disque persistant, éviter tout redéploiement pendant la soirée et garder le service éveillé.

## Pages

- **Voter** (`#/`) : connexion pseudo + code, puis choix des candidates à chaque étape.
- **Classement** (`#/classement`) : podium et classement des meilleurs guesseurs.
- **Stats** (`#/stats`) : palmarès 1920-2026, victoires par comité ou région, comités jamais titrés.
- **Admin** (`#/admin`) : ouvrir/fermer les votes, saisir les qualifiées, publier les résultats,
  liens de reconnexion des joueurs, photos.

## Étapes et points

Calquées sur le format 2026 (le format 2027 n'était pas encore publié) :

| Étape | Choix | Points |
|---|---|---|
| Top 12 | 12 parmi 31 | 1 par bonne candidate |
| Top 5 | 5 parmi les 12 qualifiées | 3 par bonne candidate |
| Classement final | les 5 finalistes, place par place | 10 (Miss France), 5 (1re dauphine), 3 (2e à 4e dauphine) |

Pour changer : tableau `STAGES` en haut de `server.js`.

## Déroulé le soir J

1. Top 12 ouvert par défaut : les joueurs votent avant l'émission.
2. Juste avant l'annonce du top 12 : **Fermer les votes**.
3. Cocher les 12 qualifiées → **Publier les résultats**. Les points s'affichent en direct.
4. **Ouvrir les votes** du Top 5, et ainsi de suite.

## Photos

Par défaut, les portraits officiels (© Benjamin Decoin / SIPA / TF1) sont affichés directement
depuis ozap.com (`data/photos.json`) : aucune copie n'est stockée sur le serveur, et le crédit
apparaît sous la grille. Si une image ne charge plus, la carte affiche les initiales.

Ordre de priorité pour une candidate : URL collée dans la page admin, puis fichier
`public/photos/<id>.jpg` (ids dans `data/candidates.json`, ex. `tahiti.jpg`), puis `data/photos.json`.

## Données

- `data/candidates.json` : les 31 candidates (source : Wikipédia, page Miss France 2027).
- `data/winners.json` : palmarès complet ; `comite` = comité actuel équivalent (Miss Paris → Île-de-France…).
