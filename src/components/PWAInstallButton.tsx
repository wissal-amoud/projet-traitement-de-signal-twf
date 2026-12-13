import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Smartphone,
  Terminal,
  X,
  ExternalLink,
  FolderArchive,
  FileCode2,
  Check,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { downloadFullProjectZip, downloadPythonProjectZip } from '../utils/zipDownload';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);
  const [downloading, setDownloading] = useState<'full' | 'python' | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  const handleDownloadFull = async () => {
    setDownloading('full');
    setDoneMsg(null);
    try {
      const count = await downloadFullProjectZip();
      setDoneMsg(`Archive SPECTRUM_LAB_Projet_Complet.zip téléchargée (${count} fichiers).`);
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadPython = async () => {
    setDownloading('python');
    setDoneMsg(null);
    try {
      const count = await downloadPythonProjectZip();
      setDoneMsg(`Archive SPECTRUM_LAB_Python.zip téléchargée (${count} fichiers).`);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDoneMsg(null);
          setShowModal(true);
        }}
        title="Télécharger le projet (.zip) ou installer SPECTRUM LAB"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-300 whitespace-nowrap shrink-0 cursor-pointer border bg-[#39ff88]/15 border-[#39ff88]/60 text-[#39ff88] hover:bg-[#39ff88]/25 hover:border-[#39ff88] shadow-[0_0_12px_rgba(57,255,136,0.2)]"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Télécharger</span>
      </button>

      {showModal &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg glass-panel rounded-2xl border border-[#00f0ff]/40 p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-white glow-cyan">
                    Télécharger &amp; Installer SPECTRUM LAB
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Téléchargez le code source (.zip) pour le rendre ou l’exécuter en local, ou installez l’app hors ligne.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Section 1 : Téléchargement direct en .zip */}
              <div className="rounded-xl bg-[#05070f]/85 border border-[#00f0ff]/30 p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[#00f0ff] flex items-center gap-2">
                  <FolderArchive className="w-4 h-4" />
                  <span>Télécharger les fichiers du projet (.zip)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={downloading !== null}
                    onClick={handleDownloadFull}
                    className="flex flex-col items-start gap-1 p-3 rounded-xl bg-[#00f0ff]/12 border border-[#00f0ff]/50 hover:bg-[#00f0ff]/20 text-left transition cursor-pointer disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Download className="w-3.5 h-3.5 text-[#00f0ff]" />
                      {downloading === 'full' ? 'Préparation…' : 'Projet Complet (.zip)'}
                    </span>
                    <span className="text-[11px] text-slate-300 leading-snug">
                      Application Web (React/TS) + Version Python incluse
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={downloading !== null}
                    onClick={handleDownloadPython}
                    className="flex flex-col items-start gap-1 p-3 rounded-xl bg-[#ff2bd6]/12 border border-[#ff2bd6]/50 hover:bg-[#ff2bd6]/20 text-left transition cursor-pointer disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <FileCode2 className="w-3.5 h-3.5 text-[#ff8be8]" />
                      {downloading === 'python' ? 'Préparation…' : 'Version Python (.zip)'}
                    </span>
                    <span className="text-[11px] text-slate-300 leading-snug">
                      app.py, dsp_engine.py &amp; requirements.txt (Streamlit)
                    </span>
                  </button>
                </div>

                {doneMsg && (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#39ff88] bg-[#39ff88]/10 border border-[#39ff88]/30 rounded-lg px-2.5 py-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{doneMsg}</span>
                  </div>
                )}
              </div>

              {/* Section 2 : Installer en application hors ligne (PWA) */}
              {!isInstalled && (
                <div className="rounded-xl bg-[#05070f]/80 border border-[#39ff88]/25 p-3.5 space-y-2.5 text-xs text-slate-200">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-[#39ff88]">
                      <Smartphone className="w-4 h-4" />
                      <span>Installer sur votre appareil (PWA hors ligne)</span>
                    </div>
                    {isInstallable && (
                      <button
                        type="button"
                        onClick={() => install()}
                        className="px-2.5 py-1 rounded-lg bg-[#39ff88] text-[#05070f] font-semibold text-[11px] hover:bg-[#6affaa] cursor-pointer"
                      >
                        Installer maintenant
                      </button>
                    )}
                  </div>

                  {isIOS ? (
                    <ol className="list-decimal list-inside space-y-1 text-slate-300">
                      <li>
                        Appuyez sur <strong className="text-white">Partager</strong> dans Safari.
                      </li>
                      <li>
                        Choisissez <strong className="text-white">Sur l’écran d’accueil</strong> puis{' '}
                        <strong className="text-white">Ajouter</strong>.
                      </li>
                    </ol>
                  ) : inIframe ? (
                    <div className="space-y-2">
                      <p className="text-slate-300 leading-relaxed">
                        L’installation directe est bloquée dans l’aperçu intégré : ouvrez l’application dans un
                        onglet indépendant puis cliquez sur l’icône d’installation dans la barre Chrome/Edge.
                      </p>
                      {currentUrl && (
                        <a
                          href={currentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00f0ff]/15 border border-[#00f0ff]/50 text-[#00f0ff] hover:bg-[#00f0ff]/25 font-medium transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ouvrir dans un nouvel onglet</span>
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-300 leading-relaxed">
                      Dans Chrome ou Edge, cliquez sur l’icône{' '}
                      <strong className="text-white">Installer</strong> dans la barre d’adresse (en haut à droite) ou
                      via <strong className="text-white">⋮ → Installer l’application</strong>.
                    </p>
                  )}
                </div>
              )}

              {/* Section 3 : Commandes d'exécution locale */}
              <div className="rounded-xl bg-[#05070f]/80 border border-white/10 p-3.5 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#ff8be8]">
                  <Terminal className="w-4 h-4" />
                  <span>Lancer en local après extraction</span>
                </div>
                <pre className="font-mono text-[11px] text-slate-300 bg-black/50 rounded-lg p-2.5 overflow-x-auto leading-relaxed">
{`# Version Web (React + Vite)
npm install && npm run dev

# Version Python (Streamlit)
cd python_app && pip install -r requirements.txt && streamlit run app.py`}
                </pre>
              </div>

              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-full py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
