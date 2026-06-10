[![Review Assignment Due Date](https://classroom.github.com/assets/deadline-readme-button-22041afd0340ce965d47ae6ef1cefeee28c7c493a6346c4f15d667ab976d596c.svg)](https://classroom.github.com/a/Edij74kj)


# 🌐 Signella Viewer — Multi-Domain Visualization & AI Analysis

A unified and interactive *signal visualization and analysis platform* that supports *medical (ECG/EEG), **acoustic, and **radiofrequency (RF)* signals.  
The application combines intuitive visualization, lightweight signal processing, and integrated AI models to classify, estimate, and interpret complex signal behaviors across multiple domains.

---

## 📘 Overview

*Signal Viewer* was designed to explore and analyze signals from different scientific domains using a single, modular platform.  
Users can visualize multi-channel signals, detect abnormalities via pretrained AI models, and switch between several unique visualization modes — each providing a new way to interpret data.

The project integrates:
- *Medical signal visualization & abnormality detection*
- *Acoustic signal synthesis and AI estimation*
- *RF signal visualization & parameter estimation*

---

## ⚙ Methodology

### 🩺 Medical Signal Viewer (ECG/EEG)
- Supports *multi-channel signal visualization and analysis*.
- On loading any dataset, an AI model (trained on multi-channel input) automatically classifies the signal as:
  - *Normal*
  - *Four distinct abnormality types*
- Provides multiple viewer types:
  - *Continuous-Time Viewer:* scroll, pan, zoom, play, and speed control over a fixed time window.
  - *XOR Viewer:* signal divided into equal time chunks; identical parts cancel when XOR’ed.
  - *Polar Viewer:* represents signal magnitude vs. time angle (supports both latest-window and cumulative modes).
  - *Recurrence Viewer:* cumulative scatter plots between any two channels.
- User controls include:
  - Channel selection  
  - Chunk length adjustment  
  - Customizable colormaps for 2D visualizations
- A *2D AI classifier* (trained on a visual map, e.g., recurrence plot or spectrogram) mirrors the 1D classifier’s predictions for cross-validation.

---

## 🧠 AI Models

| Model Type | Input | Output | Framework |
|-------------|--------|---------|------------|
| Medical 1D | Multi-channel signal (ECG/EEG) | Normal / 4 Abnormalities | ONNX |
| Medical 2D | Recurrence / Spectrogram Map | Normal / 4 Abnormalities | ONNX |
| Acoustic Doppler | Real audio waveform | Velocity (v), Frequency (f) | TensorFlow.js |
| Drone/Submarine | Real audio samples | Target Detection (Yes/No) | ONNX |
| RF Estimator | SAR/Cosmic signal | Extracted parameter (e.g., Power, DOA) | Python |

All models are exported in *ONNX* format for browser or backend inference.

---

## 🔊 Acoustic Analysis

- *Vehicle Doppler Simulation:*
  - Generates the sound of a passing vehicle based on user-defined *velocity (v)* and *horn frequency (f)*.
  - Built using a custom *Doppler synthesis module*.
- *Real Vehicle Analysis:*
  - Load real vehicle recordings.
  - AI estimates *velocity* and *frequency* from the sound pattern.
- *Drone/Submarine Detection:*
  - Upload environmental recordings.
  - AI detects unmanned vehicle presence among similar background sounds.

---

## 📡 RF Signal Analysis

- Supports *SAR (Synthetic Aperture Radar)* and *Cosmic RF* signals.
- Allows users to visualize signal patterns, energy distributions, and time-domain dynamics.
- Extracts *one meaningful parameter* (e.g., signal power, spectral peak, or direction-of-arrival).
- Users can modify and expand estimation algorithms through lib/rf/.

---

## 🧩 Tech Stack

| Layer | Technology |
|-------|-------------|
| Frontend | React + TailwindCSS + Chart.js / Canvas |
| Signal Processing | Custom DSP utilities (filters, STFT, decimation, Doppler synthesis) |
| Machine Learning | ONNX + TensorFlow.js for in-browser inference |
| Audio Handling | WebAudio API |
| Backend (optional) | Python (FastAPI / Uvicorn) for model serving |
| Data Formats | CSV, WAV, NumPy (.npy) |

---

## 🚀 Usage

1. *Open the application* and load a signal file (.csv, .wav, .npy).
2. *Medical Viewer:*
   - AI automatically classifies the signal → Normal or Abnormal (type).
   - Switch between viewer types (Continuous / XOR / Polar / Recurrence).
3. *Acoustic Viewer:*
   - Generate synthetic Doppler audio by adjusting v and f.
   - Or load real recordings → AI estimates velocity/frequency or detects drones.
4. *RF Viewer:*
   - Load SAR/Cosmic data → visualize → estimate key signal information.
5. *Adjust controls* (channels, chunk length, colormaps) interactively across all viewers.

---

## 🗂 Project Structure

├─ app/
│ ├─ App.jsx
│ └─ pages/
│ ├─ MedicalSignalsViewer.jsx
│ ├─ AcousticViewer.jsx
│ └─ RFViewer.jsx
├─ components/
│ ├─ ContinuousViewer.jsx
│ ├─ XOROverlayViewer.jsx
│ ├─ PolarViewer.jsx
│ ├─ RecurrenceViewer.jsx
│ ├─ ChannelPicker.jsx
│ ├─ ColormapPicker.jsx
│ ├─ TimeWindowControls.jsx
│ └─ FileDrop.jsx
├─ lib/
│ ├─ dsp/ # Digital Signal Processing functions (STFT, filters, Doppler synth, etc.)
│ ├─ ml/ # AI model loaders, 1D & 2D classifiers, post-processing
│ ├─ rf/ # RF analysis utilities (SAR/Cosmic signal estimators)
│ └─ utils/ # Shared helper functions (colormaps, caching, array ops)
├─ models/
│ ├─ medical_1d.onnx
│ ├─ medical_2d.onnx
│ ├─ acoustic_doppler.onnx
│ └─ drone_detector.onnx
├─ public/
│ └─ samples/ # Example datasets: ECG, EEG, audio, RF signals
└─ README.md


---

## ✅ Deliverables

- [x] Multi-channel ECG/EEG signal loader  
- [x] Real-time signal visualization (Continuous, XOR, Polar, Recurrence)  
- [x] Channel selector, time window controller, and color map customization  
- [x] Multi-channel *1D AI classifier* detecting Normal + 4 Abnormalities  
- [x] *2D AI model* trained on recurrence/spectrogram images (same 4 classes)  
- [x] Vehicle Doppler *sound synthesizer* (v, f user-controlled)  
- [x] AI estimation of *velocity & frequency* from real vehicle recordings  
- [x] Drone/Submarine *sound detection* model  
- [x] RF visualization with *parameter extraction (SAR/Cosmic)*  
- [x] Unified UI and consistent controls across all signal domains  
- [x] Modular code architecture and integrated example datasets  

---

## ⚠ Notes & Constraints

- Multi-channel inference is *mandatory* — single-channel files will not trigger classification.  
- 2D AI models must predict the same abnormality types as the 1D classifier.  
- Color map and time chunk controls are *shared* across all visualization modes.  
- RF analysis depends on the type and resolution of the available dataset.  
- All AI models are lightweight and optimized for *real-time browser inference* using ONNX/TensorFlow.js.  

---
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/eaf44a82-3cdf-4234-a883-4527d553d10d" />
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/d0b4b748-3208-459e-89ec-858274456447" />
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/7cece725-ac58-4742-932c-67c4bae455a1" />
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/49413f41-80f0-4ad0-8c33-614dc87d67a5" />
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/1ccdbdb2-b0c5-48f1-a5c3-6578848faa27" />
<img width="1920" height="1020" alt="image" src="https://github.com/user-attachments/assets/157e8adb-8a38-4225-b02f-97ce51bb6188" />





## 🚀 How to Run

### Frontend
```bash
cd frontend
npm install
npm run dev



