"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SallyState } from "@/types/sally";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const WAKE_PHRASE_RE = /\b(hey|hi|ok|okay)\s+(sally|sali|salli|sallee)\b/i;

function playActivationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 300);
  } catch {
    // Ignore audio context block
  }
}

function emptySubscribe() {
  return () => {};
}

export interface UseSallyVoiceOptions {
  language: "en-IN" | "en-US";
  wakePhraseEnabled: boolean;
  suspended?: boolean;
  onTranscriptReady: (text: string) => void;
}

export function useSallyVoice({
  language,
  wakePhraseEnabled,
  suspended = false,
  onTranscriptReady,
}: UseSallyVoiceOptions) {
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechRecognitionCtor()),
    () => true
  );

  const [micPermission, setMicPermission] = useState<
    "unknown" | "granted" | "denied" | "unsupported"
  >("unknown");
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [wakeArmed, setWakeArmed] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const activeRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);

  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speakAnimRef = useRef<number | null>(null);

  const onTranscriptRef = useRef(onTranscriptReady);
  const isListeningRef = useRef(false);
  const isSpeakingRef = useRef(false);

  useEffect(() => {
    onTranscriptRef.current = onTranscriptReady;
  }, [onTranscriptReady]);

  useEffect(() => {
    isListeningRef.current = isListening;
  }, [isListening]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  const stopMicMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (meterCtxRef.current) {
      meterCtxRef.current.close().catch(() => undefined);
      meterCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMicMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return true;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setMicPermission("granted");

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        meterCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length / 255;
          setAudioLevel(Math.min(1, avg * 2.4));
          meterRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
      return true;
    } catch {
      setMicPermission("denied");
      setVoiceNotice(
        "Microphone access denied. Enable microphone permissions in your browser settings to speak to SALLY."
      );
      return false;
    }
  }, []);

  const stopWakeListener = useCallback(() => {
    if (wakeRestartTimerRef.current) {
      clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
    if (wakeRecRef.current) {
      try {
        wakeRecRef.current.onend = null;
        wakeRecRef.current.abort();
      } catch {
        // Ignore
      }
      wakeRecRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    if (activeRecRef.current) {
      try {
        activeRecRef.current.stop();
      } catch {
        // Ignore
      }
      activeRecRef.current = null;
    }
    stopMicMeter();
    setIsListening(false);
  }, [stopMicMeter]);

  const stopSpeaking = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (speakAnimRef.current !== null) {
      cancelAnimationFrame(speakAnimRef.current);
      speakAnimRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsSpeaking(false);
    setAudioLevel(0);
  }, []);

  const startListening = useCallback(async () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice(
        "Speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari, or type below."
      );
      return;
    }

    stopSpeaking();
    stopWakeListener();
    setWakeArmed(false);
    setVoiceNotice(null);
    setLiveTranscript("");

    const permitted = await startMicMeter();
    if (!permitted) return;

    const rec = new Ctor();
    rec.lang = language;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalBuffer = "";
    let latestTranscript = "";
    let dispatched = false;

    const dispatchOnce = () => {
      if (dispatched) return;
      const text = (finalBuffer || latestTranscript).trim();
      if (text.length > 0) {
        dispatched = true;
        onTranscriptRef.current(text);
      }
    };

    rec.onstart = () => {
      setIsListening(true);
    };

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const seg = res[0]?.transcript ?? "";
        if (res.isFinal) {
          finalBuffer += `${seg} `;
        } else {
          interim += seg;
        }
      }
      latestTranscript = `${finalBuffer}${interim}`.trim();
      setLiveTranscript(latestTranscript);
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setMicPermission("denied");
        setVoiceNotice("Microphone permission blocked by browser.");
      } else if (event.error === "network") {
        setVoiceNotice("Voice recognition requires an active internet connection.");
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        setVoiceNotice(`Voice recognition error: ${event.error}`);
      }
    };

    rec.onend = () => {
      activeRecRef.current = null;
      setIsListening(false);
      stopMicMeter();
      dispatchOnce();
      setTimeout(() => setLiveTranscript(""), 600);
    };

    activeRecRef.current = rec;
    try {
      rec.start();
    } catch {
      setIsListening(false);
      stopMicMeter();
    }
  }, [language, startMicMeter, stopMicMeter, stopSpeaking, stopWakeListener]);

  // Wake Phrase ("Hey Sally") loop while app is visible and idle
  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (
      !wakePhraseEnabled ||
      !Ctor ||
      suspended ||
      isListening ||
      isSpeaking ||
      micPermission === "denied"
    ) {
      stopWakeListener();
      return;
    }

    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      stopWakeListener();
      return;
    }

    let cancelled = false;

    const armWakeListener = () => {
      if (cancelled || isListeningRef.current || isSpeakingRef.current) return;
      if (document.visibilityState !== "visible") return;

      const rec = new Ctor();
      rec.lang = language;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (!cancelled) setWakeArmed(true);
      };

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript ?? "";
          const match = text.match(WAKE_PHRASE_RE);
          if (match) {
            const afterWake = text
              .slice((match.index ?? 0) + match[0].length)
              .replace(/^[\s,.:;!?-]+/, "")
              .trim();

            if (afterWake.length >= 3 && res.isFinal) {
              stopWakeListener();
              setWakeArmed(false);
              playActivationChime();
              onTranscriptRef.current(afterWake);
              return;
            } else if (afterWake.length < 3) {
              stopWakeListener();
              setWakeArmed(false);
              playActivationChime();
              void startListening();
              return;
            }
          }
        }
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setMicPermission("denied");
          setWakeArmed(false);
          cancelled = true;
        }
      };

      rec.onend = () => {
        wakeRecRef.current = null;
        setWakeArmed(false);
        if (!cancelled && !isListeningRef.current && !isSpeakingRef.current) {
          wakeRestartTimerRef.current = setTimeout(armWakeListener, 500);
        }
      };

      wakeRecRef.current = rec;
      try {
        rec.start();
      } catch {
        setWakeArmed(false);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        armWakeListener();
      } else {
        stopWakeListener();
        setWakeArmed(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    const initialTimer = setTimeout(armWakeListener, 50);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      stopWakeListener();
    };
  }, [
    isListening,
    isSpeaking,
    language,
    micPermission,
    startListening,
    stopWakeListener,
    suspended,
    wakePhraseEnabled,
  ]);

  // ElevenLabs streaming speech playback
  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      stopSpeaking();
      stopWakeListener();
      setWakeArmed(false);

      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setIsSpeaking(true);

      const startSyntheticAudioPulse = () => {
        const started = performance.now();
        const loop = () => {
          const t = (performance.now() - started) / 1000;
          const level =
            0.35 +
            0.3 * Math.abs(Math.sin(t * 7.2)) +
            0.2 * Math.abs(Math.sin(t * 13.4));
          setAudioLevel(Math.min(1, level));
          speakAnimRef.current = requestAnimationFrame(loop);
        };
        loop();
      };

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as {
            code?: string;
            error?: string;
          };
          if (errJson.code === "TTS_NOT_CONFIGURED") {
            setVoiceNotice(
              "ElevenLabs voice is not configured yet. Add ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID in .env.local."
            );
          } else {
            setVoiceNotice(errJson.error || "Unable to synthesize speech.");
          }
          setIsSpeaking(false);
          setAudioLevel(0);
          return;
        }

        const audioEl = new Audio();
        audioElRef.current = audioEl;

        const canUseMediaSource =
          typeof MediaSource !== "undefined" &&
          MediaSource.isTypeSupported("audio/mpeg") &&
          Boolean(res.body);

        if (canUseMediaSource && res.body) {
          const mediaSource = new MediaSource();
          const objUrl = URL.createObjectURL(mediaSource);
          audioUrlRef.current = objUrl;
          audioEl.src = objUrl;

          await new Promise<void>((resolve, reject) => {
            mediaSource.addEventListener(
              "sourceopen",
              async () => {
                try {
                  const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
                  const reader = res.body!.getReader();
                  let playbackStarted = false;

                  const appendChunk = (chunk: Uint8Array) =>
                    new Promise<void>((resAppend, rejAppend) => {
                      const onEnd = () => {
                        sourceBuffer.removeEventListener("updateend", onEnd);
                        sourceBuffer.removeEventListener("error", onErr);
                        resAppend();
                      };
                      const onErr = () => {
                        sourceBuffer.removeEventListener("updateend", onEnd);
                        sourceBuffer.removeEventListener("error", onErr);
                        rejAppend(new Error("MediaSource append error"));
                      };
                      sourceBuffer.addEventListener("updateend", onEnd);
                      sourceBuffer.addEventListener("error", onErr);
                      const bufferCopy = new Uint8Array(chunk.byteLength);
                      bufferCopy.set(chunk);
                      sourceBuffer.appendBuffer(bufferCopy.buffer);
                    });

                  while (true) {
                    if (controller.signal.aborted) break;
                    const { value, done } = await reader.read();
                    if (done) break;
                    if (value && value.byteLength > 0) {
                      await appendChunk(value);
                      if (!playbackStarted) {
                        playbackStarted = true;
                        startSyntheticAudioPulse();
                        audioEl.play().catch(() => undefined);
                      }
                    }
                  }

                  if (mediaSource.readyState === "open") {
                    mediaSource.endOfStream();
                  }
                  if (!playbackStarted) {
                    startSyntheticAudioPulse();
                    await audioEl.play().catch(() => undefined);
                  }
                  resolve();
                } catch (err) {
                  reject(err);
                }
              },
              { once: true }
            );
          });
        } else {
          const blob = await res.blob();
          if (controller.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          audioEl.src = url;
          startSyntheticAudioPulse();
          await audioEl.play();
        }

        await new Promise<void>((resolve) => {
          audioEl.onended = () => resolve();
          audioEl.onerror = () => resolve();
        });
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setVoiceNotice("Speech playback interrupted or failed.");
        }
      } finally {
        if (speakAnimRef.current !== null) {
          cancelAnimationFrame(speakAnimRef.current);
          speakAnimRef.current = null;
        }
        setIsSpeaking(false);
        setAudioLevel(0);
      }
    },
    [stopSpeaking, stopWakeListener]
  );

  useEffect(() => {
    return () => {
      stopListening();
      stopWakeListener();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking, stopWakeListener]);

  const wakeStatus: "off" | "armed" | "paused" = !wakePhraseEnabled || !speechSupported
    ? "off"
    : suspended || isListening || isSpeaking
      ? "paused"
      : wakeArmed
        ? "armed"
        : "paused";

  const derivedState: SallyState = isSpeaking
    ? "speaking"
    : isListening
      ? "listening"
      : "idle";

  return {
    speechSupported,
    micPermission: speechSupported ? micPermission : "unsupported",
    isListening,
    isSpeaking,
    wakeStatus,
    liveTranscript,
    audioLevel,
    voiceNotice,
    setVoiceNotice,
    derivedState,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
