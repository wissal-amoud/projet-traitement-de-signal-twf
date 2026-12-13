# SPECTRUM LAB — Traitement Numérique du Signal

Projet pédagogique réalisé dans le cadre du module **Traitement Numérique du Signal (TNS)** à l'ENSA.

SPECTRUM LAB propose des outils interactifs pour explorer les signaux et les notions fondamentales du traitement numérique du signal.

## Contenu du projet

### Application web (React + TypeScript + Vite)
- **Signaux & FFT** : visualisation des signaux et de leur spectre.
- **Synthèse de Fourier** : composition de signaux à partir de composantes sinusoïdales.
- **Filtre passe-bas** : étude et comparaison du filtrage.
- **Échantillonnage** : exploration de l'échantillonnage, du critère de Shannon et des répliques spectrales.
- **Studio Voix** : visualisation de la forme d'onde, du spectre FFT et du spectrogramme.

### Application Python (Streamlit)
Le dossier `python_app/` contient une version Python avec les cinq espaces pédagogiques décrits ci-dessus.

## Structure

- `src/` : code source de l'application React et composants de visualisation.
- `public/` : icônes et ressources de l'application.
- `python_app/` : application Python, moteur DSP et dépendances.
- `index.html`, `package.json`, `vite.config.ts` : configuration de l'application web.
- `Rapport TNS.pdf` : rapport du projet.

## Lancer l'application web

Prérequis : Node.js et npm.

```bash
npm install
npm run dev
```

Pour générer la version de production :

```bash
npm run build
npm run preview
```

## Lancer la version Python

Prérequis : Python.

```bash
cd python_app
python -m venv .venv
```

Activer l'environnement virtuel :

- Windows : `.venv\Scripts\activate`
- macOS / Linux : `source .venv/bin/activate`

Installer les dépendances et lancer l'application :

```bash
pip install -r requirements.txt
streamlit run app.py
```

## Rapport

Le rapport du projet est disponible dans le dépôt sous le nom **Rapport TNS.pdf**.

---
Projet académique — Traitement Numérique du Signal (TNS).
