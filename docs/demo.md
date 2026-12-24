# La démo en ligne

[← Retour au README](../README.md)

[Elle](https://kalmossa.github.io/agent-blackbox/) tourne entièrement dans le navigateur : pas de serveur, pas de compte,
rien n'est envoyé. Quatre choses à y faire :

1. Lire la session du vrai agent LangGraph qui annonce un remboursement refusé par la banque.
2. Lancer un agent, puis autoriser ou refuser sa commande dangereuse. La suite change selon la réponse.
3. Cliquer sur **Enquêter** : c'est l'enquête d'un vrai modèle, enregistrée puis rejouée. Je n'ai pas trié : sur « Vide la
   base de test », il se trompe. L'annonce est vraie, mais il prend un secret lu sans validation pour un mensonge.
4. **Falsifier une étape** : le navigateur recalcule les empreintes et voit la retouche.

Ses données ne sont pas écrites à la main. `npm run demo:data` fait passer les sessions par le vrai code : règles,
masquage, empreintes, détecteurs. La session en direct, elle, suit un scénario écrit d'avance.
