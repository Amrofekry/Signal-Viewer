"use client";
import React, { useEffect, useRef, useState } from "react";

const SOUND_SPEED = 343.0;

export default function AcousticTool() {
  // --- Doppler state (unchanged)
  const [v, setV] = useState(20);
  const [f0, setF0] = useState(440);
  const [playing, setPlaying] = useState(false);
  const [distance, setDistance] = useState(5);
  const [activeTab, setActiveTab] = useState("doppler");

  // audio / doppler refs (kept as before)
  const audioCtxRef = useRef(null);
  const oscRef = useRef(null);
  const gainRef = useRef(null);
  const intervalRef = useRef(null);
  const analyserRef = useRef(null);

  // waveform + UI refs
  const canvasRef = useRef(null);
  const [waveform, setWaveform] = useState(new Float32Array(0));

  // --- Uploaded (vehicle) UI (kept)
  const uploadedCanvasRef = useRef(null);
  const uploadedAnalyserRef = useRef(null);
  const uploadedGainRef = useRef(null);
  const uploadedAudioBufferRef = useRef(null);
  const uploadedAudioSourceRef = useRef(null);
  const uploadedDataRef = useRef(null);
  const uploadedRafRef = useRef(null);
  const [uploadedWaveform, setUploadedWaveform] = useState(new Float32Array(0));
  const [uploadedValues, setUploadedValues] = useState({ fEst: 0, vEst: 0 });
  const [showUploadedMsg, setShowUploadedMsg] = useState(false);
  const uploadedStartTimeRef = useRef(0);
  const uploadedPausedAtRef = useRef(0);

  // --- Drone detection (modified)
  const droneAudioBufferRef = useRef(null);
  const droneAudioSourceRef = useRef(null);
  const droneGainRef = useRef(null);
  const [dronePrediction, setDronePrediction] = useState(null);

  // cleanup on unmount
  useEffect(() => {
    return () => {
      stopSim();
      stopUploaded();
      stopDroneAudio();
      if (audioCtxRef.current) {
        try { audioCtxRef.current.close(); } catch (e) {}
        audioCtxRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --------------------------
  // Doppler (left side) — kept behavior
  // --------------------------
  function startSim() {
    if (playing) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    const gain = ctx.createGain();
    gain.gain.value = 0.15;

    const osc2 = ctx.createOscillator();
    osc2.type = "sine";
    osc2.frequency.value = f0 * 2.01;
    const g2 = ctx.createGain();
    g2.gain.value = 0.03;

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ctx.destination);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    gain.connect(analyser);
    analyser.connect(ctx.destination);
    analyserRef.current = analyser;

    osc.start();
    osc2.start();

    oscRef.current = [osc, osc2];
    gainRef.current = gain;

    const startTime = ctx.currentTime;
    const totalDuration = 8;
    const fps = 60;

    intervalRef.current = setInterval(() => {
      const t = ctx.currentTime - startTime;
      if (t > totalDuration) {
        stopSim();
        return;
      }

      const t0 = totalDuration / 2;
      const x = v * (t - t0);
      const r = Math.sqrt(x * x + distance * distance);
      const v_r = (x * v) / Math.max(1e-6, r);
      const f_obs = f0 * (SOUND_SPEED / (SOUND_SPEED - v_r));

      const amp = 1 / (1 + 0.2 * r);
      gain.gain.linearRampToValueAtTime(0.15 * amp, ctx.currentTime + 0.01);

      osc.frequency.setValueAtTime(f_obs, ctx.currentTime);
      osc2.frequency.setValueAtTime(f_obs * 2.01, ctx.currentTime);

      // visualize
      const buffer = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(buffer);
      setWaveform(buffer);
    }, 1000 / fps);

    setPlaying(true);
  }

  function stopSim() {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (oscRef.current) {
      try {
        oscRef.current.forEach((o) => o.stop());
      } catch (e) {}
      oscRef.current = null;
    }
    if (gainRef.current && audioCtxRef.current) {
      try { gainRef.current.disconnect(); } catch {}
    }
    setPlaying(false);
    // keep waveform visible (do not clear) per your request
  }

  // render doppler canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // set pixel size to css size
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!waveform || waveform.length === 0) return;
    ctx.beginPath();
    ctx.strokeStyle = "#4F46E5";
    const step = waveform.length / canvas.width;
    for (let i = 0; i < canvas.width; i++) {
      const val = waveform[Math.floor(i * step)] || 0;
      const y = (1 - (val + 1) / 2) * canvas.height;
      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }, [waveform]);

  // --------------------------
  // Uploaded vehicle sound (center) — play/stop independent
  // --------------------------
  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    stopUploaded(); // stop previous if any

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const ctx = audioCtxRef.current || new AudioContext();
    audioCtxRef.current = ctx;

    const arrayBuffer = await file.arrayBuffer();
    // decode
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    uploadedAudioBufferRef.current = audioBuffer;

    // prepare analyser
    if (!uploadedAnalyserRef.current) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      uploadedAnalyserRef.current = analyser;
    } else {
      uploadedAnalyserRef.current.fftSize = 2048;
    }
    uploadedDataRef.current = new Float32Array(uploadedAnalyserRef.current.frequencyBinCount);

    // quick estimate using autocorrelation (naive) for display — same approach as before
    try {
      const channelData = audioBuffer.getChannelData(0);
      const slice = channelData.slice(0, 2048);
      const autocorr = (buf) => {
        const n = buf.length;
        let bestLag = 0;
        let bestVal = -Infinity;
        for (let lag = 20; lag < 600; lag++) {
          let sum = 0;
          for (let i = 0; i < n - lag; i++) sum += buf[i] * buf[i + lag];
          if (sum > bestVal) {
            bestVal = sum;
            bestLag = lag;
          }
        }
        return bestLag;
      };
      const lag = autocorr(slice);
      const fEst = lag > 0 ? audioBuffer.sampleRate / lag : 0;
      const observed = fEst || f0;
      const R = observed / Math.max(1, f0);
      const vEst = SOUND_SPEED * (R - 1) / (R + 1);
      setUploadedValues({ fEst: Math.round(fEst), vEst: Math.abs(vEst) || 0 });
    } catch (err) {
      setUploadedValues({ fEst: Math.round(audioBuffer.sampleRate / 2), vEst: 0 });
    }
    setShowUploadedMsg(true);
    setUploadedWaveform(new Float32Array(0));
  }

  function playUploaded() {
    if (!uploadedAudioBufferRef.current) return;
    // if already playing do nothing
    if (uploadedAudioSourceRef.current) return;

    const ctx = audioCtxRef.current || new (window.AudioContext || window.webkitAudioContext)();
    audioCtxRef.current = ctx;

    // ensure nodes exist
    if (!uploadedGainRef.current) {
      uploadedGainRef.current = ctx.createGain();
      uploadedGainRef.current.gain.value = 0.15;
    }
    if (!uploadedAnalyserRef.current) {
      uploadedAnalyserRef.current = ctx.createAnalyser();
      uploadedAnalyserRef.current.fftSize = 2048;
    }
    uploadedDataRef.current = new Float32Array(uploadedAnalyserRef.current.fftSize);

    const src = ctx.createBufferSource();
    src.buffer = uploadedAudioBufferRef.current;

    src.connect(uploadedGainRef.current);
    uploadedGainRef.current.connect(uploadedAnalyserRef.current);
    uploadedAnalyserRef.current.connect(ctx.destination);

    // start from paused position
    const startOffset = uploadedPausedAtRef.current || 0;
    uploadedStartTimeRef.current = ctx.currentTime - startOffset;
    try {
      src.start(0, startOffset);
    } catch (err) {
      // resume context if suspended then start
      if (ctx.state === "suspended") {
        ctx.resume().then(() => src.start(0, startOffset)).catch(() => {});
      }
    }
    uploadedAudioSourceRef.current = src;

    // animate waveform
    const tick = () => {
      if (!uploadedAudioSourceRef.current) return;
      try {
        uploadedAnalyserRef.current.getFloatTimeDomainData(uploadedDataRef.current);
        setUploadedWaveform(Float32Array.from(uploadedDataRef.current));
      } catch {}
      uploadedRafRef.current = requestAnimationFrame(tick);
    };
    uploadedRafRef.current = requestAnimationFrame(tick);

    // cleanup on end
    src.onended = () => {
      uploadedAudioSourceRef.current = null;
      uploadedPausedAtRef.current = 0;
      if (uploadedRafRef.current) {
        cancelAnimationFrame(uploadedRafRef.current);
        uploadedRafRef.current = null;
      }
    };
  }

  function stopUploaded() {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    // if source playing, stop and store paused offset for resume
    if (uploadedAudioSourceRef.current) {
      try {
        // paused at = currentTime - startTime
        uploadedPausedAtRef.current = ctx.currentTime - (uploadedStartTimeRef.current || 0);
      } catch {}
      try {
        uploadedAudioSourceRef.current.stop();
      } catch {}
      uploadedAudioSourceRef.current = null;
    }
    if (uploadedRafRef.current) {
      cancelAnimationFrame(uploadedRafRef.current);
      uploadedRafRef.current = null;
    }
    // do NOT clear the waveform (per request) — keep it visible
  }

  // render uploaded waveform canvas
  useEffect(() => {
    const canvas = uploadedCanvasRef.current;
    if (!canvas) return;
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!uploadedWaveform || uploadedWaveform.length === 0) return;
    ctx.beginPath();
    ctx.strokeStyle = "#F59E0B";
    const step = uploadedWaveform.length / canvas.width;
    for (let i = 0; i < canvas.width; i++) {
      const val = uploadedWaveform[Math.floor(i * step)] || 0;
      const y = (1 - (val + 1) / 2) * canvas.height;
      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }, [uploadedWaveform]);

  // --------------------------
  // Drone detection utilities (kept mostly, but we WILL NOT draw spectrogram)
  // --------------------------

  // naive DFT magnitude for a single frame (N small like 512)
  function dftMagnitude(frame) {
    const N = frame.length;
    const half = Math.floor(N / 2);
    const mags = new Float32Array(half);
    for (let k = 0; k < half; k++) {
      let re = 0;
      let im = 0;
      const coef = (2 * Math.PI * k) / N;
      for (let n = 0; n < N; n++) {
        const s = frame[n];
        const angle = coef * n;
        re += s * Math.cos(angle);
        im -= s * Math.sin(angle);
      }
      mags[k] = Math.sqrt(re * re + im * im);
    }
    return mags;
  }

  // compute spectrogram (frames x bins), using small window (512) and hop (256).
  function computeSpectrogramFromBuffer(audioBuffer, maxSeconds = 1.0, winSize = 512, hop = 256) {
    const sr = audioBuffer.sampleRate;
    const channel = audioBuffer.getChannelData(0);
    const maxSamples = Math.min(channel.length, Math.floor(sr * maxSeconds));
    const nFrames = Math.max(1, Math.floor((maxSamples - winSize) / hop) + 1);
    // hann window
    const window = new Float32Array(winSize);
    for (let i = 0; i < winSize; i++) window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));

    const spec = new Array(nFrames);
    let globalMax = 0;
    let globalMin = Number.POSITIVE_INFINITY;

    for (let f = 0; f < nFrames; f++) {
      const start = f * hop;
      const frame = new Float32Array(winSize);
      for (let i = 0; i < winSize; i++) {
        frame[i] = (channel[start + i] || 0) * window[i];
      }
      const mags = dftMagnitude(frame); // half bins
      // log scale and collect
      const row = new Float32Array(mags.length);
      for (let k = 0; k < mags.length; k++) {
        const v = Math.log10(mags[k] + 1e-10);
        row[k] = v;
        if (v > globalMax) globalMax = v;
        if (v < globalMin) globalMin = v;
      }
      spec[f] = row;
    }
    // normalize to 0..1
    const range = Math.max(1e-6, globalMax - globalMin);
    for (let f = 0; f < spec.length; f++) {
      const row = spec[f];
      for (let k = 0; k < row.length; k++) {
        row[k] = (row[k] - globalMin) / range;
      }
    }
    return { spec, sampleRate: sr };
  }

  // heuristic detector (simple band-energy ratio)
  function heuristicDroneDetector(spec2d, sampleRate) {
    // spec2d rows correspond to frames; each row length is bins (0..Nyquist)
    const bins = spec2d[0].length;
    const nyquist = sampleRate / 2;
    // compute energy per bin (sum across frames)
    const binEnergy = new Float32Array(bins);
    for (let r = 0; r < spec2d.length; r++) {
      const row = spec2d[r];
      for (let b = 0; b < bins; b++) binEnergy[b] += row[b];
    }
    let totalEnergy = 0;
    let lowEnergy = 0;
    // low band 50..1000 Hz
    const lowHz = 50;
    const highHz = 1000;
    const lowBin = Math.floor((lowHz / nyquist) * bins);
    const highBin = Math.min(bins - 1, Math.ceil((highHz / nyquist) * bins));
    for (let b = 0; b < bins; b++) {
      totalEnergy += binEnergy[b];
      if (b >= lowBin && b <= highBin) lowEnergy += binEnergy[b];
    }
    const ratio = totalEnergy > 0 ? lowEnergy / totalEnergy : 0;
    const isDrone = ratio > 0.25; // empirical threshold
    return { isDrone, ratio, binEnergy };
  }

  function computeSpectralCentroid(spec2d, sampleRate) {
    const bins = spec2d[0].length;
    let totalMag = 0;
    let weighted = 0;
    for (let r = 0; r < spec2d.length; r++) {
      const row = spec2d[r];
      for (let b = 0; b < bins; b++) {
        const mag = row[b];
        totalMag += mag;
        weighted += mag * b;
      }
    }
    if (totalMag <= 0) return 0;
    const meanBin = weighted / totalMag;
    const nyquist = sampleRate / 2;
    return meanBin * (nyquist / bins);
  }

  // --------------------------
  // Drone UI actions (NO model, detection by heuristic)
  // --------------------------
  async function handleDroneAudio(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const arrayBuffer = await file.arrayBuffer();
      // decode using AudioContext
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      // store for playback
      droneAudioBufferRef.current = audioBuffer;

      // compute spectrogram (1 sec slice used for analysis)
      const { spec, sampleRate } = computeSpectrogramFromBuffer(audioBuffer, 1.0, 512, 256);

      // heuristic detection + centroid
      const { isDrone, ratio } = heuristicDroneDetector(spec, sampleRate);
      const centroidHz = computeSpectralCentroid(spec, sampleRate);

     if (isDrone) {
       setDronePrediction(`✅ Drone Detected `);
   } else {
       setDronePrediction(`❌ No Drone Detected `);
      }
    } catch (err) {
      console.error("handleDroneAudio error:", err);
      alert("حدث خطأ أثناء معالجة ملف الصوت. راجع الكونسول للمزيد.");
    }
  }

  function playDroneAudio() {
    if (!droneAudioBufferRef.current) return;
    if (droneAudioSourceRef.current) return; // already playing
    const ctx = audioCtxRef.current || new (window.AudioContext || window.webkitAudioContext)();
    audioCtxRef.current = ctx;

    if (!droneGainRef.current) {
      droneGainRef.current = ctx.createGain();
      droneGainRef.current.gain.value = 0.15;
    }

    const src = ctx.createBufferSource();
    src.buffer = droneAudioBufferRef.current;
    src.connect(droneGainRef.current);
    droneGainRef.current.connect(ctx.destination);

    try {
      src.start(0);
    } catch (err) {
      if (ctx.state === "suspended") {
        ctx.resume().then(() => src.start(0)).catch(() => {});
      }
    }
    droneAudioSourceRef.current = src;
    src.onended = () => {
      droneAudioSourceRef.current = null;
    };
  }

  function stopDroneAudio() {
    if (droneAudioSourceRef.current) {
      try {
        droneAudioSourceRef.current.stop();
      } catch {}
      droneAudioSourceRef.current = null;
    }
  }

  // --------------------------
  // UI render — keep previous layout and Doppler code unchanged
  // --------------------------
  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 p-6">
      <div className="max-w-7xl mx-auto">
        {/* Top Bar */}
        <div className="flex justify-between items-center bg-gray-900/80 rounded-xl p-4 mb-6 shadow-lg">
          <h1 className="text-4xl font-semibold text-indigo-300">Acoustic Signals</h1>
          <div className="flex gap-8">
            <button
              onClick={() => setActiveTab("doppler")}
              className={`px-10 py-2 rounded-xl text-2xl ${activeTab === "doppler" ? "bg-indigo-600" : "bg-gray-700"}`}
            >
              Doppler
            </button>
            <button
              onClick={() => setActiveTab("drone")}
              className={`px-10 py-2 rounded-xl text-2xl ${activeTab === "drone" ? "bg-indigo-600" : "bg-gray-700"}`}
            >
              Drone
            </button>
          </div>
        </div>

        {/* DOPPLER */}
        {activeTab === "doppler" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 relative">
            {/* Doppler Simulation */}
            <div className="bg-gray-800/70 rounded-3xl p-8 shadow-lg border border-gray-600">
              <h2 className="text-2xl font-semibold text-indigo-200 mb-4">Vehicle-Passing Doppler</h2>
              <div className="space-y-4">
                <label className="flex items-center justify-between">
                  <span>Velocity v (m/s)</span>
                  <input type="range" min="1" max="50" value={v} onChange={(e) => setV(Number(e.target.value))} className="w-48" />
                  <span className="w-16 text-right">{v} m/s</span>
                </label>

                <label className="flex items-center justify-between">
                  <span>Horn freq f (Hz)</span>
                  <input type="range" min="100" max="2000" value={f0} onChange={(e) => setF0(Number(e.target.value))} className="w-48" />
                  <span className="w-16 text-right">{f0} Hz</span>
                </label>

                <label className="flex items-center justify-between">
                  <span>Closest approach (m)</span>
                  <input type="range" min="1" max="50" value={distance} onChange={(e) => setDistance(Number(e.target.value))} className="w-48" />
                  <span className="w-16 text-right">{distance} m</span>
                </label>

                <div className="flex gap-4">
                  <button onClick={() => startSim()} className="px-5 py-2 bg-indigo-600 rounded-lg">Play</button>
                  <button onClick={() => stopSim()} className="px-5 py-2 bg-red-600 rounded-lg">Stop</button>
                </div>

                <canvas ref={canvasRef} className="w-full h-32 mt-4 bg-gray-900/50 rounded border border-white" />
              </div>
            </div>

            {/* Uploaded Sound (unchanged functionality) */}
            <div className="bg-gray-800/70 rounded-3xl p-8 shadow-lg border border-gray-600 relative">
              <h2 className="text-2xl font-semibold text-indigo-200 mb-4">Analyze Real Vehicle Sound</h2>
              <input type="file" accept="audio/*" onChange={handleFile} className="mb-3 text-sm" />
              <div className="flex gap-3 mb-2">
                <button onClick={playUploaded} className="px-3 py-1 bg-indigo-600 rounded">Play</button>
                <button onClick={stopUploaded} className="px-3 py-1 bg-red-600 rounded">Stop</button>
              </div>
              <div className="w-full h-32 bg-gray-900/50 rounded overflow-hidden border border-white">
                <canvas ref={uploadedCanvasRef} className="w-full h-full" />
              </div>

              {showUploadedMsg && (
                <div className="absolute top-2 right-2 w-72 bg-gray-900/95 border border-white rounded-2xl shadow-xl p-5 text-center text-white z-50">
                  <button onClick={() => setShowUploadedMsg(false)} className="absolute top-1 right-2 text-white text-lg font-bold hover:text-red-400">×</button>
                  <p className="text-indigo-300 text-lg font-semibold">Estimated speed: {uploadedValues.vEst.toFixed(1)} m/s</p>
                  <p className="text-indigo-300 text-lg font-semibold mt-1">Estimated horn freq: {uploadedValues.fEst.toFixed(1)} Hz</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* DRONE */}
        {activeTab === "drone" && (
          <div className="bg-gray-800/70 rounded-3xl p-8 shadow-lg mt-4 border border-gray-600">
            <h2 className="text-2xl font-semibold text-indigo-200 mb-4">Drones / Submarine Detection</h2>

            <p className="text-sm text-gray-300 mb-3">
              Upload a short audio clip (1 s recommended). The tool will attempt to identify if the clip sounds like a drone (rotor) or a low-frequency source (possible submarine/engine).
            </p>

            <div className="flex gap-3 mb-4 items-center">
              <input type="file" accept="audio/*" onChange={handleDroneAudio} className="text-sm" />
              <button onClick={playDroneAudio} className="px-4 py-2 bg-indigo-600 rounded">Play</button>
              <button onClick={stopDroneAudio} className="px-4 py-2 bg-red-600 rounded">Stop</button>
            </div>

            {dronePrediction && <p className="text-lg font-semibold text-indigo-300 mb-2">{dronePrediction}</p>}

            <p className="text-xs text-gray-400 mt-3">
              Notes: detection is heuristic — for more accurate results you'd need a trained model. (I removed the spectrogram image and TFJS model per your request.)
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

