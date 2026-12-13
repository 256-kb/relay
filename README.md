# Relay — Chat IA BYOK (PWA)

Application web progressive (PWA) légère, privée et sans aucune dépendance externe : renseignez simplement l'URL de votre source API compatible OpenAI, votre clé API et le modèle souhaité pour discuter directement depuis votre navigateur ou en application installée.

## Fonctionnalités

- **100 % local et privé** : la clé API, les paramètres et l'historique restent uniquement dans le `localStorage` de votre appareil et les requêtes partent directement du navigateur vers votre source.
- **Compatible toute source OpenAI-like** : OpenRouter, OpenAI, Ollama, LM Studio, vLLM, Featherless, proxies personnels, etc.
- **Streaming SSE temps réel** : gestion des blocs de réflexion (`reasoning_content` / `<think>...</think>`), rendu Markdown sécurisé, blocs de code avec bouton *Copier*, bouton *Stop* et régénération.
- **Installable (PWA)** : manifeste complet, icônes 192×192 / 512×512 et Service Worker hors ligne pour l'interface.

## Déployer et installer en PWA

Pour que l'installation PWA fonctionne sur mobile (iOS Safari / Android Chrome) et sur ordinateur, le dossier `chat-pwa/` doit être servi en **HTTPS** (ou en `localhost` sur votre propre machine) :

1. **Hébergement statique gratuit (recommandé)** :
   - Déposez le dossier `chat-pwa/` sur **Netlify Drop**, **Cloudflare Pages**, **Vercel** ou **GitHub Pages**.
   - Ouvrez l'URL HTTPS obtenue sur votre téléphone ou navigateur desktop puis cliquez sur **Installer** (ou *Ajouter à l'écran d'accueil* sur iOS).
2. **En local sur votre ordinateur** :
   ```bash
   python3 -m http.server 8080
   ```
   Puis ouvrez `http://localhost:8080`.

## Note pour les serveurs locaux (Ollama / LM Studio)

Si vous utilisez la PWA depuis un domaine HTTPS ou un autre port vers un serveur local comme Ollama, pensez à autoriser le CORS côté serveur :

- **Ollama** : lancez avec `OLLAMA_ORIGINS="*" ollama serve`.
- **LM Studio** : activez l'option **Enable CORS** dans l'onglet *Local Server*.
