# Accès et sécurité

[← Retour au README](../README.md)

La démo en ligne ne contient que des sessions fictives. Le vrai outil n'a pas de site public : par défaut, il tourne sur ta machine et n'écoute que sur `127.0.0.1`. Tu peux aussi
[l'installer sur un serveur](deploiement.md), en HTTPS. Et il faut se connecter,
car d'autres programmes tournent sur cette machine, à commencer par l'agent surveillé.

| Identité | Écrire des événements | Lire | Répondre à l'agent, changer les règles |
|---|---|---|---|
| Capteur (clé d'API) | oui | non | non |
| Agent extérieur (clé de lecture, MCP) | non | oui | non |
| Lecteur (compte) | non | oui | non |
| Opérateur (compte) | non | oui | oui |

Pas d'inscription en ligne : un compte se crée en ligne de commande, sur la machine.

| Risque | Protection |
|---|---|
| L'agent valide sa propre demande | La clé du capteur ne permet ni de lire ni de répondre |
| Mot de passe volé | Double authentification : code à 6 chiffres, valable une seule fois, et codes de secours |
| Base de données volée | Secrets de double authentification chiffrés, mots de passe hachés avec scrypt et un sel, jetons et clés stockés sous forme d'empreinte |
| Mots de passe essayés en série | 5 essais par compte et 30 par adresse, toutes les 5 minutes |
| Deviner quels comptes existent | Même réponse et même calcul pour un compte inconnu |
| Un autre site agit à ta place (CSRF) | Cookie `SameSite=Strict` et contrôle de l'origine, port compris |
| Script glissé dans une session (XSS) | Politique de contenu stricte, cookie illisible par les scripts |
| Connexion oubliée ouverte | Expire après 12 h, vérifiée à chaque requête, flux en direct compris |
| Secret dans une commande | Masqué avant l'écriture |
| « Qui a autorisé ça ? » | Page **Accès** : connexions, échecs, réponses, règles changées |

Ces accès sont testés sur la vraie API (`apps/api/test/integration`).

La double authentification s'active dans la page **Compte**. Sur un serveur, elle est obligatoire pour répondre aux agents.
