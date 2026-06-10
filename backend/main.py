from __future__ import annotations

import io
import os
from typing import List, Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# قلّل لوغز TensorFlow
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

# TensorFlow/Keras
from tensorflow.keras.models import load_model
from tensorflow.keras.optimizers import Adam


app = FastAPI(title="Signal Viewer Backend", version="1.1")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],   # فضّل تحدد origin تبع Vite/الديف سيرفر في الإنتاج
    allow_methods=["*"],
    allow_headers=["*"],
)

# =========================
# ECG model (12-lead) config
# =========================
MODEL_PATH = os.getenv("MODEL_PATH", "models/model.hdf5")
_model = None           # lazy-load ECG model
_ecg_labels: Optional[List[str]] = None


def get_ecg_model():
    """Load and (optionally) compile the ECG model once."""
    global _model
    if _model is None:
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError(f"ECG model file not found: {MODEL_PATH}")
        m = load_model(MODEL_PATH, compile=False)
        try:
            m.compile(loss="binary_crossentropy", optimizer=Adam())
        except Exception:
            pass
        _model = m
    return _model


def try_load_labels() -> Optional[List[str]]:
    """يحاول يقرأ labels من LABELS_PATH أو من models/labels.txt|json"""
    import json

    paths = []
    if os.getenv("LABELS_PATH"):
        paths.append(os.getenv("LABELS_PATH"))
    paths += ["models/labels.txt", "models/labels.json"]

    for path in paths:
        if not path or not os.path.exists(path):
            continue
        try:
            if path.lower().endswith(".txt"):
                with open(path, "r", encoding="utf-8") as f:
                    labels = [ln.strip() for ln in f if ln.strip()]
                return labels or None
            else:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and isinstance(data.get("labels"), list):
                    return [str(x) for x in data["labels"]]
                if isinstance(data, list):
                    return [str(x) for x in data]
        except Exception:
            continue
    return None


def df_to_ecg_array(df: pd.DataFrame, target_len: int = 4096) -> np.ndarray:
    """
    يحوّل CSV لـ (1, target_len, 12) للموديل.
    بيدوّر على أسماء Leads المعروفة؛ لو مش لاقي، بياخد أول 12 عمود بعد أول عمود (وقت).
    """
    lead_sets = [
        [f"Lead_{i}" for i in range(1, 13)],
        ["ECG I", "ECG II", "ECG III", "ECG aVR", "ECG aVL", "ECG aVF", "ECG V1", "ECG V2", "ECG V3", "ECG V4", "ECG V5", "ECG V6"],
        ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"],
    ]

    cols = list(df.columns)
    chosen = None
    for cand in lead_sets:
        if all(name in cols for name in cand):
            chosen = cand
            break

    if chosen is None:
        if len(cols) <= 1:
            raise ValueError("CSV must contain at least a time column and one signal column.")
        take = min(12, len(cols) - 1)
        data = [df.iloc[:, c].to_numpy(dtype=float, copy=False) for c in range(1, 1 + take)]
    else:
        data = [df[name].to_numpy(dtype=float, copy=False) for name in chosen]

    signals: List[np.ndarray] = []
    for sig in data:
        if len(sig) < target_len:
            sig = np.pad(sig, (0, target_len - len(sig)))
        else:
            sig = sig[:target_len]
        signals.append(sig)

    if len(signals) < 12:
        for _ in range(12 - len(signals)):
            signals.append(np.zeros(target_len, dtype=float))
    elif len(signals) > 12:
        signals = signals[:12]

    ecg = np.stack(signals, axis=-1)   # (4096, 12)
    ecg = np.expand_dims(ecg, axis=0)  # (1, 4096, 12)
    return ecg


class PredictResponse(BaseModel):
    probs: List[float]
    labels: Optional[List[str]] = None


@app.post("/api/predict", response_model=PredictResponse)
async def ecg_predict_endpoint(
    file: UploadFile = File(...),
    model_path: Optional[str] = Form(None),
):
    """ECG: يستقبل CSV ويعيد probabilities (+ labels لو متوفرة)."""
    try:
        content = await file.read()
        df = pd.read_csv(io.BytesIO(content))

        x = df_to_ecg_array(df, target_len=4096)

        global MODEL_PATH, _model, _ecg_labels
        if model_path and model_path != MODEL_PATH:
            MODEL_PATH = model_path
            _model = None
            _ecg_labels = None

        model = get_ecg_model()
        y_score = model.predict(x, verbose=0)  # (1, n_classes)
        probs = np.asarray(y_score, dtype=float).reshape(-1).tolist()

        if _ecg_labels is None:
            labels = try_load_labels()
            _ecg_labels = labels if labels and len(labels) == len(probs) else None

        return PredictResponse(probs=probs, labels=_ecg_labels)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"ECG prediction failed: {e}")


# =========================
# EEG model (tabular CSV + row selection by index OR first-column value)
# =========================
def eeg_mse(y_true, y_pred):
    import tensorflow as tf
    return tf.reduce_mean(tf.square(y_true - y_pred))


_EEG_MODEL = None
EEG_MODEL_PATH = os.getenv("EEG_MODEL_PATH", "models/eeg_model.h5")


def get_eeg_model():
    global _EEG_MODEL
    if _EEG_MODEL is None:
        if not os.path.exists(EEG_MODEL_PATH):
            raise FileNotFoundError(f"EEG model not found at {EEG_MODEL_PATH}")
        _EEG_MODEL = load_model(EEG_MODEL_PATH, custom_objects={"mse": eeg_mse}, compile=False)
    return _EEG_MODEL


class EegPredictResponse(BaseModel):
    kind: str = "eeg"
    row_index: int
    row_id: Optional[str] = None
    prob: float
    label: str


@app.post("/api/eeg/predict", response_model=EegPredictResponse)
async def eeg_predict_endpoint(
    file: UploadFile = File(...),
    index: Optional[int] = Form(None),                 # اختيار بالـ row number (0-based)
    id_value: Optional[str] = Form(None),              # اختيار بقيمة أول عمود (ID)
    drop_id_from_features: bool = Form(True),          # لو True: هنشيل أول عمود من الـ features
    model_path: Optional[str] = Form(None),
):
    """
    EEG CSV كبير:
      - تقدر تختار الصف إمّا بـ index (رقم صف 0-based) أو بـ id_value (قيمة أول عمود).
      - بنشيل الأعمدة ["name","status"] لو موجودة، وبعدين (اختياري) بنشيل أول عمود لو هو ID.
      - بنعمل StandardScaler على كل الجدول، بعدين نطابق أبعاد الـ features مع model.input_shape[-1].

    الحقول:
      file: CSV
      index: رقم الصف (اختياري)
      id_value: قيمة أول عمود لتحديد الصف (اختياري). لو اتحطت، بتتغلب على index.
      drop_id_from_features: افتراضي True (ينصح به لو أول عمود معرف وليس feature)
      model_path: مسار نموذج EEG بديل (اختياري)

    الاستجابة:
      { kind, row_index, row_id, prob, label }
    """
    try:
        # اختيار موديل مختلف لو مطلوب
        global EEG_MODEL_PATH, _EEG_MODEL
        if model_path and model_path != EEG_MODEL_PATH:
            EEG_MODEL_PATH = model_path
            _EEG_MODEL = None

        content = await file.read()
        if not content:
            raise ValueError("Empty file.")

        df = pd.read_csv(io.BytesIO(content))
        if df.shape[0] == 0:
            raise ValueError("CSV has no rows.")

        # --- حدد الصف المطلوب ---
        # لو id_value اتبعت: دوري في أول عمود على أول صف يطابق القيمة
        chosen_row_index: Optional[int] = None
        chosen_row_id: Optional[str] = None

        first_col_name = df.columns[0]
        first_col_series = df.iloc[:, 0]

        if id_value is not None and str(id_value).strip() != "":
            # حاول توافق النوع
            if pd.api.types.is_numeric_dtype(first_col_series):
                try:
                    target = float(id_value)
                    mask = np.isclose(first_col_series.astype(float).values, target)
                except Exception:
                    # fallback للمقارنة النصية
                    mask = first_col_series.astype(str).values == str(id_value)
            else:
                mask = first_col_series.astype(str).values == str(id_value)

            idxs = np.flatnonzero(mask)
            if idxs.size == 0:
                raise HTTPException(status_code=404, detail=f"id_value '{id_value}' not found in first column '{first_col_name}'.")
            chosen_row_index = int(idxs[0])
            chosen_row_id = str(df.iloc[chosen_row_index, 0])
        else:
            # استخدم index (لو مبعوت)
            if index is None:
                raise HTTPException(status_code=400, detail="You must provide either 'index' (row number) or 'id_value' (first-column value).")
            if index < 0 or index >= len(df):
                raise HTTPException(status_code=416, detail=f"index {index} out of range [0, {len(df)-1}]")
            chosen_row_index = int(index)
            chosen_row_id = str(df.iloc[chosen_row_index, 0])

        # --- جهّز الـ features ---
        # شيل أعمدة meta لو موجودة
        X = df.drop(columns=["name", "status"], errors="ignore")

        # لو اخترنا الصف بـ id_value، غالبًا أول عمود ID → نشيله من الـ features لو Requested
        if drop_id_from_features and X.shape[1] > 0:
            # تأكد إننا بنشيل أول عمود الحالي في X (مش شرط يكون نفس أول عمود الأصلي لو اتشالت أعمدة)
            X = X.drop(columns=[X.columns[0]], errors="ignore")

        # خُد أعمدة رقمية فقط
        X = X.select_dtypes(include=[np.number]).copy()
        if X.shape[1] == 0:
            raise HTTPException(status_code=400, detail="No numeric feature columns found after dropping meta/ID columns.")

        # Standardize (fit على كل الداتا زي اسكربتك)
        from sklearn.preprocessing import StandardScaler

        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)

        # --- طابق أبعاد الموديل ---
        model = get_eeg_model()
        expected = int(model.input_shape[-1])
        actual = int(X_scaled.shape[1])
        if actual > expected:
            X_scaled = X_scaled[:, :expected]
        elif actual < expected:
            X_scaled = np.pad(X_scaled, ((0, 0), (0, expected - actual)))

        # --- استخرج العينة المطلوبة وتنبأ ---
        sample = X_scaled[chosen_row_index].reshape(1, -1)
        y_pred = model.predict(sample, verbose=0)
        prob = float(np.asarray(y_pred).reshape(-1)[0])
        label = "Parkinson's Detected" if prob > 0.5 else "Healthy"

        return EegPredictResponse(
            kind="eeg",
            row_index=chosen_row_index,
            row_id=chosen_row_id,
            prob=prob,
            label=label,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"EEG prediction failed: {e}")


@app.get("/api/health")
def health():
    return {"status": "ok"}


# =========================
# EEG model (tabular CSV + row selection by index OR first-column value)
# =========================
def eeg_mse(y_true, y_pred):
    import tensorflow as tf
    return tf.reduce_mean(tf.square(y_true - y_pred))


_EEG_MODEL = None
EEG_MODEL_PATH = os.getenv("EEG_MODEL_PATH", "models/eeg_model.h5")


def get_eeg_model():
    global _EEG_MODEL
    if _EEG_MODEL is None:
        if not os.path.exists(EEG_MODEL_PATH):
            raise FileNotFoundError(f"EEG model not found at {EEG_MODEL_PATH}")
        _EEG_MODEL = load_model(EEG_MODEL_PATH, custom_objects={"mse": eeg_mse}, compile=False)
    return _EEG_MODEL


class EegPredictResponse(BaseModel):
    kind: str = "eeg"
    row_index: int
    row_id: Optional[str] = None
    prob: float
    label: str


@app.post("/api/eeg/predict", response_model=EegPredictResponse)
async def eeg_predict_endpoint(
    file: UploadFile = File(...),
    index: Optional[int] = Form(None),                 # اختيار بالـ row number (0-based)
    id_value: Optional[str] = Form(None),              # اختيار بقيمة أول عمود (ID)
    drop_id_from_features: bool = Form(True),          # لو True: هنشيل أول عمود من الـ features
    model_path: Optional[str] = Form(None),
):

    try:
        # اختيار موديل مختلف لو مطلوب
        global EEG_MODEL_PATH, _EEG_MODEL
        if model_path and model_path != EEG_MODEL_PATH:
            EEG_MODEL_PATH = model_path
            _EEG_MODEL = None

        content = await file.read()
        if not content:
            raise ValueError("Empty file.")

        df = pd.read_csv(io.BytesIO(content))
        if df.shape[0] == 0:
            raise ValueError("CSV has no rows.")

        # --- حدد الصف المطلوب ---
        # لو id_value اتبعت: دوري في أول عمود على أول صف يطابق القيمة
        chosen_row_index: Optional[int] = None
        chosen_row_id: Optional[str] = None

        first_col_name = df.columns[0]
        first_col_series = df.iloc[:, 0]

        if id_value is not None and str(id_value).strip() != "":
            # حاول توافق النوع
            if pd.api.types.is_numeric_dtype(first_col_series):
                try:
                    target = float(id_value)
                    mask = np.isclose(first_col_series.astype(float).values, target)
                except Exception:
                    # fallback للمقارنة النصية
                    mask = first_col_series.astype(str).values == str(id_value)
            else:
                mask = first_col_series.astype(str).values == str(id_value)

            idxs = np.flatnonzero(mask)
            if idxs.size == 0:
                raise HTTPException(status_code=404, detail=f"id_value '{id_value}' not found in first column '{first_col_name}'.")
            chosen_row_index = int(idxs[0])
            chosen_row_id = str(df.iloc[chosen_row_index, 0])
        else:
            # استخدم index (لو مبعوت)
            if index is None:
                raise HTTPException(status_code=400, detail="You must provide either 'index' (row number) or 'id_value' (first-column value).")
            if index < 0 or index >= len(df):
                raise HTTPException(status_code=416, detail=f"index {index} out of range [0, {len(df)-1}]")
            chosen_row_index = int(index)
            chosen_row_id = str(df.iloc[chosen_row_index, 0])

        # --- جهّز الـ features ---
        # شيل أعمدة meta لو موجودة
        X = df.drop(columns=["name", "status"], errors="ignore")

        # لو اخترنا الصف بـ id_value، غالبًا أول عمود ID → نشيله من الـ features لو Requested
        if drop_id_from_features and X.shape[1] > 0:
            # تأكد إننا بنشيل أول عمود الحالي في X (مش شرط يكون نفس أول عمود الأصلي لو اتشالت أعمدة)
            X = X.drop(columns=[X.columns[0]], errors="ignore")

        # خُد أعمدة رقمية فقط
        X = X.select_dtypes(include=[np.number]).copy()
        if X.shape[1] == 0:
            raise HTTPException(status_code=400, detail="No numeric feature columns found after dropping meta/ID columns.")

        # Standardize (fit على كل الداتا زي اسكربتك)
        from sklearn.preprocessing import StandardScaler

        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X)

        # --- طابق أبعاد الموديل ---
        model = get_eeg_model()
        expected = int(model.input_shape[-1])
        actual = int(X_scaled.shape[1])
        if actual > expected:
            X_scaled = X_scaled[:, :expected]
        elif actual < expected:
            X_scaled = np.pad(X_scaled, ((0, 0), (0, expected - actual)))

        # --- استخرج العينة المطلوبة وتنبأ ---
        sample = X_scaled[chosen_row_index].reshape(1, -1)
        y_pred = model.predict(sample, verbose=0)
        prob = float(np.asarray(y_pred).reshape(-1)[0])
        label = "Parkinson's Detected" if prob > 0.5 else "Healthy"

        return EegPredictResponse(
            kind="eeg",
            row_index=chosen_row_index,
            row_id=chosen_row_id,
            prob=prob,
            label=label,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"EEG prediction failed: {e}")


@app.get("/api/health")
def health():
    return {"status": "ok"}
