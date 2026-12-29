// Call Audio Pipeline: supports normal mic, real-time overlap-add Girl Voice pitch/formant filter,
// and injecting Gemini AI TTS Girl Voice WAV audio straight into an active WebRTC call.

export const GIRL_VOICE_OPTIONS = [
  { id: "Aoede", label: "Sweet" },
  { id: "Kore", label: "Clear" },
  { id: "Leda", label: "Soft" },
];

export function createCallVoicePipeline(rawStream) {
  const rawTrack = rawStream?.getAudioTracks?.()?.[0] || null;
  if (!rawTrack) {
    return {
      outputTrack: null,
      setLiveGirlMode: () => {},
      setMuted: () => {},
      playWavBase64: async () => {},
      destroy: () => {},
    };
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return {
      outputTrack: rawTrack,
      setLiveGirlMode: () => {},
      setMuted: (muted) => {
        rawTrack.enabled = !muted;
      },
      playWavBase64: async () => {},
      destroy: () => {},
    };
  }

  const ctx = new AudioCtx();
  const micOnlyStream = new MediaStream([rawTrack]);
  const source = ctx.createMediaStreamSource(micOnlyStream);
  const destination = ctx.createMediaStreamDestination();

  const masterGain = ctx.createGain();
  masterGain.gain.value = 1;
  masterGain.connect(destination);

  const normalGain = ctx.createGain();
  normalGain.gain.value = 1;
  source.connect(normalGain);
  normalGain.connect(masterGain);

  // Real-time overlap-add pitch shifter (+5 semitones) + female formant EQ
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 155;

  const formantBoost = ctx.createBiquadFilter();
  formantBoost.type = "peaking";
  formantBoost.frequency.value = 2600;
  formantBoost.Q.value = 1.1;
  formantBoost.gain.value = 5.5;

  const airShelf = ctx.createBiquadFilter();
  airShelf.type = "highshelf";
  airShelf.frequency.value = 4200;
  airShelf.gain.value = 4.0;

  const girlGain = ctx.createGain();
  girlGain.gain.value = 0;

  const bufferSize = 2048;
  const grainSize = 1024;
  const pitchFactor = 1.34; // ~+5.07 semitones upward shift
  const ringLen = 8192;
  const ring = new Float32Array(ringLen);
  let writeIdx = 0;
  let readA = 0;
  let readB = grainSize / 2;

  const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    const output = event.outputBuffer.getChannelData(0);
    if (girlGain.gain.value <= 0.01) {
      output.fill(0);
      return;
    }

    for (let i = 0; i < input.length; i++) {
      ring[writeIdx] = input[i];
      writeIdx = (writeIdx + 1) % ringLen;

      // Dual-tap Hann-windowed overlap-add read
      const idxA0 = Math.floor(readA) % ringLen;
      const idxA1 = (idxA0 + 1) % ringLen;
      const fracA = readA - Math.floor(readA);
      const sampleA = ring[idxA0] * (1 - fracA) + ring[idxA1] * fracA;

      const idxB0 = Math.floor(readB) % ringLen;
      const idxB1 = (idxB0 + 1) % ringLen;
      const fracB = readB - Math.floor(readB);
      const sampleB = ring[idxB0] * (1 - fracB) + ring[idxB1] * fracB;

      const offsetA = (writeIdx - readA + ringLen) % ringLen;
      const phaseA = (offsetA % grainSize) / grainSize;
      const winA = 0.5 - 0.5 * Math.cos(2 * Math.PI * phaseA);

      const offsetB = (writeIdx - readB + ringLen) % ringLen;
      const phaseB = (offsetB % grainSize) / grainSize;
      const winB = 0.5 - 0.5 * Math.cos(2 * Math.PI * phaseB);

      output[i] = sampleA * winA + sampleB * winB;

      readA = (readA + pitchFactor) % ringLen;
      readB = (readB + pitchFactor) % ringLen;
    }
  };

  source.connect(highpass);
  highpass.connect(processor);
  processor.connect(formantBoost);
  formantBoost.connect(airShelf);
  airShelf.connect(girlGain);
  girlGain.connect(masterGain);

  let isMuted = false;
  let isLiveGirl = false;
  let activeAiSource = null;

  const ensureResumed = () => {
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  };

  const setLiveGirlMode = (enabled) => {
    ensureResumed();
    isLiveGirl = Boolean(enabled);
    normalGain.gain.setTargetAtTime(isLiveGirl ? 0 : 1, ctx.currentTime, 0.02);
    girlGain.gain.setTargetAtTime(isLiveGirl ? 1.15 : 0, ctx.currentTime, 0.02);
  };

  const setMuted = (muted) => {
    isMuted = Boolean(muted);
    rawTrack.enabled = !isMuted;
    masterGain.gain.setTargetAtTime(isMuted ? 0 : 1, ctx.currentTime, 0.02);
  };

  const playWavBase64 = async (base64Wav) => {
    if (!base64Wav) return;
    ensureResumed();
    try {
      const bin = atob(base64Wav);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }

      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      if (activeAiSource) {
        try {
          activeAiSource.stop();
        } catch {
          // ignore
        }
      }

      const bufSource = ctx.createBufferSource();
      bufSource.buffer = audioBuffer;

      // Send full-clarity Gemini voice into call stream + subtle local monitor
      const aiSendGain = ctx.createGain();
      aiSendGain.gain.value = 1.0;
      bufSource.connect(aiSendGain);
      aiSendGain.connect(destination);

      const monitorGain = ctx.createGain();
      monitorGain.gain.value = 0.28;
      bufSource.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      activeAiSource = bufSource;
      await new Promise((resolve) => {
        bufSource.onended = () => {
          if (activeAiSource === bufSource) activeAiSource = null;
          resolve();
        };
        bufSource.start();
      });
    } catch (err) {
      console.log("AI WAV playback error:", err);
    }
  };

  const destroy = () => {
    try {
      if (activeAiSource) activeAiSource.stop();
    } catch {
      // ignore
    }
    try {
      processor.disconnect();
      source.disconnect();
      destination.disconnect();
      ctx.close();
    } catch {
      // ignore
    }
  };

  return {
    outputTrack: destination.stream.getAudioTracks()[0] || rawTrack,
    setLiveGirlMode,
    setMuted,
    playWavBase64,
    destroy,
  };
}
