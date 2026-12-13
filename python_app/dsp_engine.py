import ast
import operator
import numpy as np
from scipy import signal as sp_signal


_ALLOWED_FUNCS = {
    "cos": np.cos,
    "sin": np.sin,
}

_ALLOWED_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
}

_ALLOWED_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _eval_ast(node: ast.AST, env: dict):
    """Évalue un arbre syntaxique mathématique sécurisé (sans eval brut)."""
    if isinstance(node, ast.Expression):
        return _eval_ast(node.body, env)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.Name):
        key = node.id
        if key in env:
            return env[key]
        raise ValueError(f"Symbole non autorisé : {key}")
    if isinstance(node, ast.UnaryOp) and type(node.op) in _ALLOWED_UNARY_OPS:
        return _ALLOWED_UNARY_OPS[type(node.op)](_eval_ast(node.operand, env))
    if isinstance(node, ast.BinOp) and type(node.op) in _ALLOWED_BIN_OPS:
        return _ALLOWED_BIN_OPS[type(node.op)](
            _eval_ast(node.left, env), _eval_ast(node.right, env)
        )
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        fn_name = node.func.id.lower()
        if fn_name in _ALLOWED_FUNCS and len(node.args) == 1 and not node.keywords:
            return _ALLOWED_FUNCS[fn_name](_eval_ast(node.args[0], env))
        raise ValueError(f"Fonction non autorisée : {node.func.id}")
    raise ValueError("Expression mathématique non supportée.")


def evaluate_custom_formula(expr: str, t: np.ndarray, f0: float, amplitude: float) -> np.ndarray:
    """Parse et évalue une formule utilisateur avec cos, sin, pi, t, f0, A."""
    cleaned = expr.strip().replace("pi(1)", "pi").replace("×", "*").replace("−", "-")
    if not cleaned:
        return np.zeros_like(t, dtype=float)
    tree = ast.parse(cleaned, mode="eval")
    env = {"t": t, "pi": np.pi, "f0": float(f0), "A": float(amplitude), "a": float(amplitude)}
    res = _eval_ast(tree, env)
    return np.broadcast_to(np.asarray(res, dtype=float), t.shape).copy()


def generate_signal(
    waveform: str,
    f0: float,
    amplitude: float,
    t: np.ndarray,
    tones=None,
    custom_expr: str = "",
) -> np.ndarray:
    """Génère un signal temporel x(t) : sinus, triangle, carré, dent de scie, multi-tons ou formule."""
    if waveform == "sinus":
        return amplitude * np.cos(2 * np.pi * f0 * t)
    if waveform == "triangle":
        return amplitude * sp_signal.sawtooth(2 * np.pi * f0 * t, width=0.5)
    if waveform == "carre":
        return amplitude * sp_signal.square(2 * np.pi * f0 * t)
    if waveform == "dent_de_scie":
        return amplitude * sp_signal.sawtooth(2 * np.pi * f0 * t)
    if waveform == "multi_tons" and tones:
        y = np.zeros_like(t, dtype=float)
        for freq, amp in tones:
            y += amp * np.cos(2 * np.pi * freq * t)
        return y
    if waveform == "formule" and custom_expr.strip():
        return evaluate_custom_formula(custom_expr, t, f0, amplitude)
    return amplitude * np.cos(2 * np.pi * f0 * t)


def fft(samples: np.ndarray, fe: float):
    """
    Calcule le spectre d'amplitude unilatéral linéaire par FFT SANS fenêtre (None).
    Effectue un zero-padding vers la puissance de 2 supérieure si nécessaire.
    """
    n = len(samples)
    if n <= 1:
        return np.array([0.0]), np.array([0.0])
    n_fft = 1 << (n - 1).bit_length()
    spec = np.fft.rfft(samples, n=n_fft)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / fe)
    amps = (2.0 / n) * np.abs(spec)
    amps[0] /= 2.0
    if len(amps) > 1 and n_fft % 2 == 0:
        amps[-1] /= 2.0
    return freqs, amps


def alias_frequency(f: float, fe: float) -> tuple[float, int]:
    """Calcule la fréquence repliée fa = |f - k*Fe|."""
    if fe <= 0:
        return 0.0, 0
    k = int(round(f / fe))
    return abs(f - k * fe), k


def lpf_real(samples: np.ndarray, fe: float, fc: float) -> np.ndarray:
    """Filtre passe-bas RÉEL du 1er ordre : H(f) = 1 / (1 + j*f/fc)."""
    n = len(samples)
    n_fft = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / fe)
    h = 1.0 / (1.0 + 1j * (freqs / max(1e-6, fc)))
    y = np.fft.irfft(np.fft.rfft(samples, n=n_fft) * h, n=n_fft)
    return y[:n]


def lpf_ideal(samples: np.ndarray, fe: float, fc: float) -> np.ndarray:
    """Filtre passe-bas IDÉAL : gain = 1 si |f| <= fc, 0 sinon, déphasage nul."""
    n = len(samples)
    n_fft = 1 << (n - 1).bit_length()
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / fe)
    mask = (freqs <= fc + 1e-9).astype(float)
    y = np.fft.irfft(np.fft.rfft(samples, n=n_fft) * mask, n=n_fft)
    return y[:n]


def synthesize_from_table(rows: list[tuple[float, float, bool]], dc_offset: float, t: np.ndarray) -> np.ndarray:
    """Reconstruit x(t) = A0 + Σ Ai*cos(2π*fi*t) à partir d'un tableau de raies."""
    y = np.full_like(t, float(dc_offset), dtype=float)
    for fi, ai, active in rows:
        if active and fi >= 0:
            y += float(ai) * np.cos(2 * np.pi * float(fi) * t)
    return y


def decimate_signal(samples: np.ndarray, fe_orig: float, fe_new: float, anti_alias: bool):
    """Sous-échantillonne un signal vers fe_new avec filtre passe-bas anti-repliement optionnel."""
    data = lpf_ideal(samples, fe_orig, max(50.0, 0.48 * fe_new)) if anti_alias else samples
    step = max(1, int(round(fe_orig / fe_new)))
    idx = np.arange(0, len(data), step)
    held = np.repeat(data[idx], step)[: len(data)]
    return held, idx / fe_orig, data[idx]
