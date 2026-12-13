import io
import wave
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import streamlit as st
from dsp_engine import (
    alias_frequency,
    decimate_signal,
    fft,
    generate_signal,
    lpf_ideal,
    lpf_real,
    synthesize_from_table,
)

st.set_page_config(page_title="SPECTRUM LAB — ENSA TNS", layout="wide")
st.title("SPECTRUM LAB — Traitement Numérique du Signal (ENSA)")


def help_popover(title: str, text: str, latex: str | None = None):
    """Affiche un bouton '?' ouvrant une bulle explicative courte."""
    with st.popover("?"):
        st.markdown(f"**{title}**")
        st.write(text)
        if latex:
            st.latex(latex)


tab1, tab2, tab3, tab4, tab5 = st.tabs(
    [
        "1. Signaux & FFT (TP2)",
        "2. Synthèse (TP2)",
        "3. Filtre Passe-Bas (TP2)",
        "4. Échantillonnage (TP1)",
        "5. Studio Voix (Bonus)",
    ]
)

# Valeurs suivies pour la barre de statut globale
status_fe = 1000.0
status_n = 10000

# =============================================================================
# ONGLET 1 — SIGNAUX & FFT (TP2 PARTIE 1)
# =============================================================================
with tab1:
    hcol, pcol = st.columns([8, 1])
    with hcol:
        st.subheader("Onglet 1 — Signaux & Analyse FFT (TP2 Partie 1)")
    with pcol:
        help_popover(
            "Analyse FFT sans fenêtre",
            "On calcule la FFT directe sans fenêtrage pour mesurer les raies (fi, Ai) du signal.",
            r"A_i = \frac{2|X[i]|}{N},\quad \Delta f = \frac{F_e}{N}",
        )

    col1, col2 = st.columns([1, 2])
    with col1:
        wf = st.selectbox("Type de signal", ["carre", "sinus", "triangle", "dent_de_scie", "formule"], key="t1_wf")
        f0 = st.slider("Fréquence f₀ (Hz)", 5, 100, 10, 5, key="t1_f0")
        amp = st.slider("Amplitude A (V)", 0.5, 5.0, 1.0, 0.5, key="t1_amp")
        fe_tp2 = st.number_input("Fe (Hz)", min_value=50, max_value=50000, value=1000, step=100, key="t1_fe")
        n_tp2 = st.number_input("N échantillons", min_value=64, max_value=65536, value=10000, step=500, key="t1_n")
        expr = st.text_input("Formule personnalisée", "1*cos(2*pi*10*t)", key="t1_expr")
        status_fe, status_n = float(fe_tp2), int(n_tp2)

    with col2:
        t = np.arange(int(n_tp2)) / float(fe_tp2)
        try:
            x = generate_signal(wf, float(f0), float(amp), t, custom_expr=expr)
            err_msg = None
        except Exception as exc:
            x = np.zeros_like(t)
            err_msg = str(exc)

        if err_msg:
            st.error(f"Erreur formule : {err_msg}")

        freqs, amps = fft(x, float(fe_tp2))
        dur = len(t) / float(fe_tp2)
        df = float(fe_tp2) / len(t)
        nyq = float(fe_tp2) / 2.0

        m1, m2, m3, m4 = st.columns(4)
        m1.metric("T = N/Fe", f"{dur:.2f} s")
        m2.metric("Δf = Fe/N", f"{df:.3f} Hz")
        m3.metric("Nyquist = Fe/2", f"{nyq:.1f} Hz")
        m4.metric("Signal", f"{wf} ({f0} Hz)")

        fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(9, 5.5))
        t_mask = t <= min(0.3, max(0.05, 4.0 / f0))
        ax1.plot(t[t_mask] * 1000, x[t_mask], color="#00b4d8", linewidth=1.6)
        ax1.set_title("Signal temporel x(t)")
        ax1.set_xlabel("Temps (ms)")
        ax1.set_ylabel("Amplitude (V)")
        ax1.grid(True, alpha=0.3)

        f_mask = freqs <= min(500.0, nyq)
        ax2.plot(freqs[f_mask], amps[f_mask], color="#d946ef", linewidth=1.5)
        ax2.set_title("Spectre d'amplitude unilatéral |X(f)| (sans fenêtre)")
        ax2.set_xlabel("Fréquence (Hz)")
        ax2.set_ylabel("Amplitude (V)")
        ax2.grid(True, alpha=0.3)
        st.pyplot(fig)
        plt.close(fig)

        # Relevé des pics (fi, Ai)
        peaks_rows = []
        for k in range(1, len(amps) - 1):
            if amps[k] > 0.02 * amp and amps[k] >= amps[k - 1] and amps[k] >= amps[k + 1]:
                peaks_rows.append({"Harmonique": f"f{len(peaks_rows)+1}", "fi (Hz)": round(freqs[k], 2), "Ai (V)": round(amps[k], 4)})
            if len(peaks_rows) >= 12:
                break
        df_peaks = pd.DataFrame(peaks_rows)
        st.dataframe(df_peaks, use_container_width=True, hide_index=True)

        st.info(
            f"**🧠 Interprétation** — **1) Domaine temporel :** {wf} de fréquence f₀={f0} Hz et d'amplitude A={amp} V sur T={dur:.2f} s. "
            f"**2) Domaine fréquentiel :** raie principale à {f0} Hz et {len(peaks_rows)} raies relevées avec Δf={df:.3f} Hz. "
            f"**3) Conclusion :** plus le signal a des fronts raides, plus ses harmoniques s'étendent en fréquence."
        )

# =============================================================================
# ONGLET 2 — SYNTHÈSE DE FOURIER (TP2 PARTIE 2)
# =============================================================================
with tab2:
    hcol, pcol = st.columns([8, 1])
    with hcol:
        st.subheader("Onglet 2 — Synthèse de Fourier par Tableau de Composition (TP2 Partie 2)")
    with pcol:
        help_popover(
            "Synthèse additive",
            "Reconstruit x(t) en additionnant la composante continue A0 et les raies cosinusoïdales Ai·cos(2π·fi·t) du tableau.",
            r"x(t) = A_0 + \sum_{i} A_i \cos(2\pi f_i t)",
        )

    c1, c2 = st.columns([1, 2])
    with c1:
        wf_s = st.selectbox("Signal modèle à reconstruire", ["carre", "triangle", "dent_de_scie", "sinus"], key="t2_wf")
        f0_s = st.slider("Fondamentale f₀ (Hz)", 5, 50, 10, 5, key="t2_f0")
        a0_s = st.number_input("Composante continue A₀ (V)", -5.0, 5.0, 0.0, 0.1, key="t2_a0")

        init_rows = []
        for idx in range(1, 7):
            rank = 2 * idx - 1 if wf_s in ("carre", "triangle") else idx
            if wf_s == "sinus":
                ai = 1.0 if idx == 1 else 0.0
            elif wf_s == "triangle":
                ai = 8.0 / (np.pi**2 * rank**2)
            elif wf_s == "carre":
                ai = 4.0 / (np.pi * rank)
            else:
                ai = 2.0 / (np.pi * rank)
            init_rows.append({"fi (Hz)": round(rank * f0_s, 2), "Ai (V)": round(ai, 3), "Actif": True if (wf_s != "sinus" or idx == 1) else False})

        edited_df = st.data_editor(
            pd.DataFrame(init_rows),
            num_rows="dynamic",
            use_container_width=True,
            key="t2_editor",
        )

    with c2:
        t_s = np.linspace(0, 0.25, 1000)
        x_orig = generate_signal(wf_s, float(f0_s), 1.0, t_s)
        rows_tuple = [(float(r["fi (Hz)"]), float(r["Ai (V)"]), bool(r["Actif"])) for _, r in edited_df.iterrows() if pd.notna(r["fi (Hz)"]) and pd.notna(r["Ai (V)"])]
        x_syn = synthesize_from_table(rows_tuple, float(a0_s), t_s)
        err = x_orig - x_syn
        rms_err = float(np.sqrt(np.mean(err**2)))

        terms = [f"{a:.2f}·cos(2π·{f:.0f}t)" for f, a, act in rows_tuple if act and abs(a) > 1e-4]
        st.code(f"x(t) = {a0_s:.2f} + " + (" + ".join(terms) if terms else "0"), language="text")
        st.metric("Erreur quadratique RMS", f"{rms_err:.3f} V")

        fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(9, 5.5))
        ax1.plot(t_s * 1000, x_orig, color="gray", label="Référence théorique")
        ax1.plot(t_s * 1000, x_syn, color="#f59e0b", linewidth=1.8, label="Signal synthétisé")
        ax1.plot(t_s * 1000, err, color="#00b4d8", linestyle="--", label="Erreur ε(t)")
        ax1.set_title("Synthèse temporelle vs signal de référence")
        ax1.set_xlabel("Temps (ms)")
        ax1.legend()
        ax1.grid(True, alpha=0.3)

        f_syn, a_syn = fft(x_syn, 4000.0)
        fmask = f_syn <= 400.0
        ax2.plot(f_syn[fmask], a_syn[fmask], color="#f59e0b")
        ax2.set_title("Spectre du signal synthétisé |X_synth(f)|")
        ax2.set_xlabel("Fréquence (Hz)")
        ax2.grid(True, alpha=0.3)
        st.pyplot(fig)
        plt.close(fig)

        st.info(
            f"**🧠 Interprétation** — **1) Domaine temporel :** {len(terms)} composante(s) active(s) donnent une erreur RMS de {rms_err:.3f} V. "
            f"**2) Domaine fréquentiel :** chaque ligne du tableau crée exactement une raie à fi d'amplitude Ai. "
            f"**3) Conclusion :** ajouter des harmoniques rapproche la synthèse de la forme cible."
        )

# =============================================================================
# ONGLET 3 — FILTRE PASSE-BAS (TP2 PARTIE 3)
# =============================================================================
with tab3:
    hcol, pcol = st.columns([8, 1])
    with hcol:
        st.subheader("Onglet 3 — Filtrage Passe-Bas : Réel vs Idéal (TP2 Partie 3)")
    with pcol:
        help_popover(
            "Filtre passe-bas réel vs idéal",
            "Le filtre réel 1er ordre atténue progressivement (−3 dB à fc) avec un déphasage (−45° à fc). Le filtre idéal coupe net à fc sans déphasage.",
            r"H_{\text{réel}}(f) = \frac{1}{1 + j\frac{f}{f_c}}",
        )

    c1, c2 = st.columns([1, 2])
    with c1:
        wf_f = st.selectbox("Signal d'entrée Xin(t)", ["carre", "sinus", "triangle", "dent_de_scie"], key="t3_wf")
        f0_f = st.slider("Fréquence f₀ (Hz)", 5, 60, 10, 5, key="t3_f0")
        fc = st.slider("Fréquence de coupure fc (Hz)", 1, 500, 10, 1, key="t3_fc")
        mode_f = st.radio("Type de filtre", ["Les deux", "Réel (1er ordre)", "Idéal"], key="t3_mode")

        r_ratio = f0_f / max(1e-6, fc)
        gain_real = 1.0 / np.sqrt(1.0 + r_ratio**2)
        phase_real_deg = -np.degrees(np.arctan(r_ratio))
        st.metric("Gain réel |H(f₀)|", f"{gain_real:.3f} ({20*np.log10(max(gain_real, 1e-6)):.1f} dB)")
        st.metric("Déphasage réel φ(f₀)", f"{phase_real_deg:.1f}°")

    with c2:
        fe_f = 1000.0
        t_f = np.arange(4096) / fe_f
        xin = generate_signal(wf_f, float(f0_f), 1.0, t_f)
        x_real = lpf_real(xin, fe_f, float(fc))
        x_ideal = lpf_ideal(xin, fe_f, float(fc))

        sl = slice(1000, 1400)
        fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(9, 5.5))
        ax1.plot(t_f[sl] * 1000, xin[sl], color="#ef4444", label="Xin(t)")
        if mode_f in ("Les deux", "Réel (1er ordre)"):
            ax1.plot(t_f[sl] * 1000, x_real[sl], color="#eab308", linewidth=1.8, label="Xout réel")
        if mode_f in ("Les deux", "Idéal"):
            ax1.plot(t_f[sl] * 1000, x_ideal[sl], color="#22c55e", linewidth=1.8, label="Xout idéal")
        ax1.set_title(f"Entrée vs Sortie filtrée (fc = {fc} Hz)")
        ax1.set_xlabel("Temps (ms)")
        ax1.legend()
        ax1.grid(True, alpha=0.3)

        f_resp = np.linspace(0, 250, 400)
        h_real_curve = 1.0 / np.sqrt(1.0 + (f_resp / max(1e-6, fc)) ** 2)
        h_ideal_curve = (f_resp <= fc).astype(float)
        ax2.plot(f_resp, h_real_curve, color="#eab308", label="|H réel(f)|")
        ax2.plot(f_resp, h_ideal_curve, color="#22c55e", linestyle="--", label="|H idéal(f)|")
        ax2.axvline(f0_f, color="#00b4d8", linestyle=":", label=f"f₀ = {f0_f} Hz")
        ax2.set_title("Réponse en fréquence |H(f)|")
        ax2.set_xlabel("Fréquence (Hz)")
        ax2.legend()
        ax2.grid(True, alpha=0.3)
        st.pyplot(fig)
        plt.close(fig)

        st.info(
            f"**🧠 Interprétation** — **1) Domaine temporel :** à fc={fc} Hz (f₀={f0_f} Hz), le filtre réel atténue à {gain_real:.3f} et déphase de {phase_real_deg:.1f}°. "
            f"**2) Domaine fréquentiel :** les harmoniques > fc sont coupées (brutalement en idéal, à −20 dB/décade en réel). "
            f"**3) Conclusion :** baisser fc élimine les harmoniques hautes et arrondit le signal."
        )

# =============================================================================
# ONGLET 4 — ÉCHANTILLONNAGE & SHANNON (TP1)
# =============================================================================
with tab4:
    hcol, pcol = st.columns([8, 1])
    with hcol:
        st.subheader("Onglet 4 — Échantillonnage, Shannon & Répliques k·Fe (TP1)")
    with pcol:
        help_popover(
            "Théorème de Shannon et repliement",
            "Échantillonner à Fe duplique le spectre X(f) autour de chaque multiple k·Fe. Si Fe < 2·fmax, les répliques se chevauchent (aliasing).",
            r"F_e > 2 f_{\max}, \qquad f_a = |f - k F_e|",
        )

    scenario = st.radio(
        "Scénarios du TP1",
        [
            "1) x1(t) = cos(2π·1000t), Fe = 20 kHz",
            "2) x1(t) à Fe = 8 kHz",
            "3) x(t) = cos(1k) + 2cos(2k) + 5cos(8k), Fe = 20 kHz",
            "4) Limite Shannon Fe = 16 kHz",
            "5) Aliasing Fe = 8 kHz",
        ],
        horizontal=True,
    )
    tones = [(1000.0, 1.0), (2000.0, 2.0), (8000.0, 5.0)]
    default_fe = 20000
    if scenario.startswith("1)"):
        tones = [(1000.0, 1.0)]
    elif scenario.startswith("2)"):
        tones = [(1000.0, 1.0)]
        default_fe = 8000
    elif scenario.startswith("4)"):
        default_fe = 16000
    elif scenario.startswith("5)"):
        default_fe = 8000

    col_ctrl, col_plot = st.columns([1, 2])
    with col_ctrl:
        fe_s = st.slider("Fe (Hz)", 1000, 20000, default_fe, 1000, key="t4_fe")
        aa_tp1 = st.checkbox("Filtre anti-repliement (fc ≤ Fe/2)", value=False, key="t4_aa")
        fmax = max(f for f, _ in tones)
        shannon_ok = fe_s > 2 * fmax or aa_tp1
        if shannon_ok:
            st.success(f"🟢 Shannon respecté / protégé (Fe = {fe_s} Hz, 2·fmax = {int(2*fmax)} Hz)")
        elif fe_s == 2 * fmax:
            st.warning(f"🟠 Cas limite Fe = 2·fmax = {fe_s} Hz")
        else:
            st.error(f"🔴 Aliasing : Fe ({fe_s} Hz) < 2·fmax ({int(2*fmax)} Hz)")

        alias_rows = []
        for f_comp, amp_comp in tones:
            fa, k_val = alias_frequency(f_comp, float(fe_s))
            alias_rows.append(
                {
                    "f réelle (Hz)": int(f_comp),
                    "Amp": amp_comp,
                    "k": k_val,
                    "fa = |f − k·Fe| (Hz)": round(fa, 1),
                    "État": "Filtrée" if (aa_tp1 and f_comp > fe_s / 2) else ("Repliée" if f_comp > fe_s / 2 else "Correcte"),
                }
            )
        st.dataframe(pd.DataFrame(alias_rows), use_container_width=True, hide_index=True)

    with col_plot:
        t_cont = np.linspace(0, 0.004, 800)
        x_cont = generate_signal("multi_tons", 1000, 1.0, t_cont, tones=tones)
        t_ech = np.arange(0, 0.004 + 1e-9, 1.0 / fe_s)
        tones_eff = [(f, a) for f, a in tones if (not aa_tp1 or f <= fe_s / 2)]
        x_ech = generate_signal("multi_tons", 1000, 1.0, t_ech, tones=tones_eff) if tones_eff else np.zeros_like(t_ech)

        fig, (ax_t, ax_f) = plt.subplots(2, 1, figsize=(9, 5.8))
        ax_t.plot(t_cont * 1000, x_cont, color="gray", label="Signal continu x(t)")
        ax_t.stem(t_ech * 1000, x_ech, linefmt="y-", markerfmt="yo", basefmt=" ", label="Échantillons x[n]")
        ax_t.set_title("(a) Domaine temporel : continu vs échantillons")
        ax_t.set_xlabel("Temps (ms)")
        ax_t.legend()
        ax_t.grid(True, alpha=0.3)

        for k in range(-3, 4):
            for f_comp, amp_c in tones_eff:
                for sgn in (-1, 1):
                    rf = sgn * f_comp + k * fe_s
                    col = "#00b4d8" if k == 0 else ("#ef4444" if abs(rf) <= fe_s / 2 else "#d946ef")
                    ax_f.stem([rf], [amp_c / 2], linefmt=col, markerfmt="o", basefmt=" ")
        ax_f.axvspan(-fe_s / 2, fe_s / 2, color="#22c55e", alpha=0.1)
        ax_f.set_xlim(-25000, 25000)
        ax_f.set_title("(c) Spectre échantillonné Xe(f) : répliques autour de k·Fe")
        ax_f.set_xlabel("Fréquence (Hz)")
        ax_f.grid(True, alpha=0.3)
        st.pyplot(fig)
        plt.close(fig)

        st.info(
            f"**🧠 Interprétation** — **1) Domaine temporel :** échantillonnage à Fe={fe_s} Hz (Nyquist={fe_s/2:.0f} Hz) pour fmax={fmax:.0f} Hz. "
            f"**2) Domaine fréquentiel :** répliques centrées sur 0, ±{fe_s}, ±{2*fe_s} Hz ; toute raie > Fe/2 se replie en fa=|f−k·Fe| si le filtre anti-repliement est désactivé. "
            f"**3) Conclusion :** {'Shannon respecté ou protégé par filtrage.' if shannon_ok else 'Sous-échantillonnage avec repliement spectral.'}"
        )

# =============================================================================
# ONGLET 5 — STUDIO VOIX (BONUS)
# =============================================================================
with tab5:
    hcol, pcol = st.columns([8, 1])
    with hcol:
        st.subheader("Onglet 5 — Studio Voix (Bonus)")
    with pcol:
        help_popover(
            "Spectrogramme Temps × Fréquence",
            "L'axe horizontal représente le temps (en secondes) et l'axe vertical la fréquence (0 à 8 kHz). La couleur montre l'intensité de chaque fréquence. Il permet de voir comment la fondamentale et les formants de la voix évoluent dans le temps.",
        )

    audio_file = st.audio_input("Enregistrez votre voix (ou utilisez le bouton de démo ci-dessous)")
    use_demo = st.checkbox("Utiliser une voyelle synthétique de démonstration (44,1 kHz)", value=(audio_file is None))

    samples = None
    sr = 44100
    if audio_file is not None and not use_demo:
        raw_bytes = audio_file.read()
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf_wav:
            sr = wf_wav.getframerate()
            frames = wf_wav.readframes(wf_wav.getnframes())
            samples = np.frombuffer(frames, dtype=np.int16).astype(float) / 32768.0
    elif use_demo:
        t_v = np.linspace(0, 2.0, int(sr * 2.0), endpoint=False)
        env = np.sin(np.pi * t_v / 2.0)
        f0_v = 140.0 + 12.0 * np.sin(2 * np.pi * 2.0 * t_v)
        samples = env * 0.4 * (
            0.45 * np.sin(2 * np.pi * f0_v * t_v)
            + 0.5 * np.sin(2 * np.pi * 730 * t_v)
            + 0.4 * np.sin(2 * np.pi * 1150 * t_v)
            + 0.25 * np.sin(2 * np.pi * 2600 * t_v)
            + 0.22 * np.sin(2 * np.pi * 5200 * t_v)
        )

    if samples is not None and len(samples) > 512:
        fe_voice = st.select_slider("Fe simulée (Hz)", options=[2000, 4000, 8000, 16000, 44100], value=8000)
        aa_voice = st.checkbox("Filtre anti-repliement ON", value=False, key="t5_aa")
        proc, _, _ = decimate_signal(samples, float(sr), float(fe_voice), aa_voice)

        win_len = min(4096, len(samples))
        freqs_o, amps_o = fft(samples[:win_len], float(sr))
        freqs_v, amps_v = fft(proc[:win_len], float(sr))

        fig, (ax_w, ax_f, ax_sp) = plt.subplots(3, 1, figsize=(9, 8.2))
        n_disp = min(len(samples), int(0.025 * sr))
        t_disp = np.arange(n_disp) / sr * 1000
        ax_w.plot(t_disp, samples[:n_disp], color="gray", label="Originale")
        ax_w.plot(t_disp, proc[:n_disp], color="#22c55e" if aa_voice else "#ef4444", label=f"Fe={fe_voice} Hz")
        ax_w.set_title("1) Forme d'onde vocale (25 ms)")
        ax_w.legend()
        ax_w.grid(True, alpha=0.3)

        mask_o = freqs_o <= 8000
        ax_f.plot(freqs_o[mask_o], amps_o[mask_o], color="#00b4d8", label="Originale")
        ax_f.plot(freqs_v[mask_o], amps_v[mask_o], color="#22c55e" if aa_voice else "#ef4444", label="Rééchantillonnée")
        ax_f.set_title("2) Spectre FFT (sans fenêtre)")
        ax_f.legend()
        ax_f.grid(True, alpha=0.3)

        ax_sp.specgram(proc, NFFT=512, Fs=sr, noverlap=256, cmap="viridis")
        ax_sp.set_ylim(0, 8000)
        ax_sp.axhline(fe_voice / 2, color="#ef4444", linestyle="--", label="Fe/2")
        ax_sp.set_title("3) Spectrogramme (Temps × Fréquence)")
        ax_sp.set_ylabel("Fréquence (Hz)")
        ax_sp.set_xlabel("Temps (s)")

        plt.tight_layout()
        st.pyplot(fig)
        plt.close(fig)

        st.info(
            f"**🧠 Interprétation** — **1) Domaine temporel :** voix à Fe_micro={sr} Hz simulée à Fe={fe_voice} Hz (Nyquist={fe_voice/2:.0f} Hz). "
            f"**2) Domaine fréquentiel :** {'filtre anti-repliement actif : aigus > Fe/2 coupés proprement.' if aa_voice else 'sans filtre : les composantes > Fe/2 se replient en rouge dans la bande audible.'} "
            f"**3) Conclusion :** à 8 kHz (téléphonie), un filtre passe-bas est indispensable pour éviter le son métallique."
        )

st.divider()
st.caption(
    f"Barre d'état : Fe = {status_fe:.0f} Hz | N = {status_n} | "
    f"T = {status_n / status_fe:.3f} s | Δf = {status_fe / status_n:.3f} Hz | Nyquist = {status_fe / 2:.1f} Hz"
)
