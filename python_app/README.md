# SPECTRUM LAB — Version Python (Streamlit + NumPy + SciPy + Matplotlib)

Équivalent Python de **SPECTRUM LAB** (ENSA · Traitement Numérique du Signal) couvrant strictement les TP1 & TP2 et le Studio Voix (bonus) :
- **Onglet 1** : Signaux & FFT sans fenêtre (TP2 Partie 1)
- **Onglet 2** : Synthèse de Fourier par tableau de composition (TP2 Partie 2)
- **Onglet 3** : Filtre Passe-Bas Réel vs Idéal (TP2 Partie 3)
- **Onglet 4** : Échantillonnage, Shannon & répliques `k·Fe` (TP1)
- **Onglet 5** : Studio Voix avec forme d'onde, spectre FFT et spectrogramme

## Installation

```bash
cd python_app
python -m venv .venv
source .venv/bin/activate   # Windows : .venv\Scripts\activate
pip install -r requirements.txt
```

## Exécution

```bash
streamlit run app.py
```
