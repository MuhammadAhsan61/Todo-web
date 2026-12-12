import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import toast from "react-hot-toast";
import {
  Mic,
  Square,
  Send,
  Paperclip,
  X,
  FileText,
  Image as ImageIcon,
  AudioLines,
  Activity,
  Radio,
  Trash2,
} from "lucide-react";

const formatSize = (size) => {
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(0)} KB`
    : `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

export default function ChatInput() {
  const navigate = useNavigate();

  const [message, setMessage] = useState("");
  const [files, setFiles] = useState([]);
  const [audioFile, setAudioFile] = useState(null);
  const [audioPreview, setAudioPreview] = useState("");
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [levels, setLevels] = useState(Array(40).fill(3));

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const analyserRef = useRef(null);
  const audioContextRef = useRef(null);
  const animationRef = useRef(null);
  const timerRef = useRef(null);

  // Audio preview
  useEffect(() => {
    if (!audioFile) {
      setAudioPreview("");
      return;
    }

    const url = URL.createObjectURL(audioFile);
    setAudioPreview(url);

    return () => URL.revokeObjectURL(url);
  }, [audioFile]);

  // Cleanup audio resources
  const cleanupAudio = useCallback(() => {
    cancelAnimationFrame(animationRef.current);
    clearInterval(timerRef.current);

    streamRef.current?.getTracks().forEach((track) => track.stop());

    if (audioContextRef.current?.state !== "closed") {
      audioContextRef.current?.close();
    }

    streamRef.current = null;
    analyserRef.current = null;
    audioContextRef.current = null;

    setLevels(Array(40).fill(3));
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudio();
    };
  }, [cleanupAudio]);

  // Timer
  const formatTime = (seconds) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;

    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  };

  // Real-time audio visualizer
  const startVisualizer = (analyser) => {
    const data = new Uint8Array(analyser.frequencyBinCount);

    const update = () => {
      analyser.getByteFrequencyData(data);

      const bars = Array.from({ length: 40 }, (_, i) => {
        const position = Math.floor((i / 40) * data.length * 0.8);

        return Math.max(3, (data[position] / 255) * 55);
      });

      setLevels(bars);
      animationRef.current = requestAnimationFrame(update);
    };

    update();
  };

  // Start recording
  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone requires HTTPS or localhost.");
      }

      if (!window.MediaRecorder) {
        throw new Error("Audio recording is not supported in this browser.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      streamRef.current = stream;

      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (AudioContextClass) {
        const context = new AudioContextClass();
        audioContextRef.current = context;

        const analyser = context.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.8;

        const source = context.createMediaStreamSource(stream);
        source.connect(analyser);

        analyserRef.current = analyser;

        await context.resume();
        startVisualizer(analyser);
      }

      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ].find((type) => MediaRecorder.isTypeSupported(type));

      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );

      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        if (blob.size > 0) {
          const extension = blob.type.includes("ogg")
            ? "ogg"
            : blob.type.includes("mp4")
              ? "mp4"
              : "webm";

          setAudioFile(
            new File([blob], `jarvis-recording.${extension}`, {
              type: blob.type,
            })
          );
        }

        cleanupAudio();
        setRecording(false);
      };

      recorder.onerror = (event) => {
        console.error("Recorder error:", event.error);
        cleanupAudio();
        setRecording(false);
      };

      recorder.start(250);
      setRecordingTime(0);
      setRecording(true);

      timerRef.current = setInterval(() => {
        setRecordingTime((previous) => previous + 1);
      }, 1000);
    } catch (error) {
      console.error("Microphone error:", error);
      cleanupAudio();
      setRecording(false);
      toast.error(error.message || "Unable to access microphone.");
    }
  };

  // Stop recording
  const stopRecording = () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
  };

  // File selection
  const handleFiles = (event) => {
    const selected = Array.from(event.target.files || []);

    setFiles((previous) => [...previous, ...selected]);
    event.target.value = "";
  };

  const removeFile = (index) => {
    setFiles((previous) => previous.filter((_, i) => i !== index));
  };

  // Text input
  const handleTextChange = (event) => {
    setMessage(event.target.value);

    event.target.style.height = "auto";
    event.target.style.height = `${Math.min(event.target.scrollHeight, 130)}px`;
  };

  // Delete Recording
  const deleteRecording = () => {
    setAudioFile(null);
    setAudioPreview("");
    setRecording(false);
    setLevels(Array(40).fill(3));
    setRecordingTime(0);
  };

  // Send everything
  const handleSend = async () => {
    if (
      loading ||
      recording ||
      (!message.trim() && !audioFile && files.length === 0)
    ) {
      return;
    }

    const token = localStorage.getItem("jwt");

    if (!token) {
      toast.error("Please log in first.");
      return;
    }

    const formData = new FormData();
    formData.append("message", message);

    files.forEach((file) => {
      formData.append("files", file);
    });

    if (audioFile) {
      formData.append("audio", audioFile);
    }

    setLoading(true);

    try {
      const response = await axios.post(
        `${window.apiURL}/todo/add-ai`,
        formData,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      toast.success(response.data?.message || "Todos added successfully!");

      setMessage("");
      setFiles([]);
      setAudioFile(null);
      setAudioPreview("");
      setRecordingTime(0);

      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }

      navigate("/dashboard/todos");
    } catch (error) {
      console.error("Message sending failed:", error);
      toast.error(
        error?.response?.data?.message ||
          error?.response?.data?.error ||
          "Failed to send message."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="jarvis-mono relative isolate w-full min-w-0 overflow-hidden rounded-2xl border border-neutral-800 bg-black p-3.5 text-white shadow-2xl sm:rounded-3xl sm:p-5 md:p-6">
      {/* Background effects */}
      <div className="pointer-events-none absolute inset-0 -z-10 opacity-[0.09]">
        <div className="jarvis-grid absolute inset-0" />
      </div>

      <div className="jarvis-scan pointer-events-none absolute inset-x-0 top-0 z-0" />

      {/* Header */}
      <header className="relative flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-neutral-700 bg-neutral-900 sm:h-10 sm:w-10">
            <Activity size={18} className="text-white" />
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold tracking-[0.22em] sm:tracking-[0.25em]">
              J.A.R.V.I.S.
            </h2>

            <p className="mt-0.5 truncate text-[9px] tracking-[0.18em] text-neutral-500 sm:mt-1 sm:tracking-[0.2em]">
              ADVANCED AI SYSTEM
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900 px-3 py-1.5 sm:py-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              recording ? "animate-pulse bg-white" : "bg-neutral-500"
            }`}
          />

          <span className="text-[9px] tracking-widest text-neutral-300">
            {recording ? "LISTENING" : loading ? "PROCESSING" : "ONLINE"}
          </span>
        </div>
      </header>

      {/* Main audio interface */}
      <div className="relative my-6 flex flex-col items-center text-center sm:my-8 md:my-10">
        <div className="flex items-center gap-2 text-[10px] tracking-[0.28em] text-neutral-500 sm:tracking-[0.35em]">
          <Radio size={13} />
          VOICE INTERFACE
        </div>

        {/* Microphone core */}
        <div className="relative my-5 flex h-40 w-40 items-center justify-center sm:my-7 sm:h-48 sm:w-48 md:h-56 md:w-56">
          <div
            className={`absolute inset-0 rounded-full border border-neutral-700 ${
              recording ? "jarvis-ring" : ""
            }`}
          />

          <div
            className={`absolute inset-3 rounded-full border border-neutral-800 sm:inset-4 ${
              recording ? "jarvis-ring-delay" : ""
            }`}
          />

          <div className="jarvis-orbit absolute inset-1 rounded-full">
            <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 rounded-full bg-white shadow-[0_0_12px_white]" />
          </div>

          <button
            type="button"
            onClick={recording ? stopRecording : startRecording}
            disabled={loading}
            aria-label={recording ? "Stop recording" : "Start recording"}
            className={`relative z-10 flex h-24 w-24 items-center justify-center rounded-full border transition-all duration-300 sm:h-28 sm:w-28 md:h-32 md:w-32 ${
              recording
                ? "border-white bg-white text-black shadow-[0_0_45px_rgba(255,255,255,0.2)]"
                : "border-neutral-600 bg-neutral-900 text-white hover:scale-105 hover:border-white hover:shadow-[0_0_35px_rgba(255,255,255,0.12)]"
            } disabled:opacity-40`}
          >
            {recording ? (
              <Square size={26} fill="currentColor" />
            ) : (
              <Mic size={34} strokeWidth={1.4} />
            )}
          </button>
        </div>

        {/* Live waveform */}
        <div className="flex h-12 w-full max-w-[360px] items-center justify-center gap-[2px] overflow-hidden px-1 sm:h-14 sm:gap-[3px] sm:px-2">
          {levels.map((height, index) => (
            <span
              key={index}
              className={`w-[2px] max-w-[5px] rounded-full transition-[height] duration-75 sm:w-[3px] ${
                recording ? "bg-white" : "bg-neutral-700"
              }`}
              style={{ height: `${height}px` }}
            />
          ))}
        </div>

        {/* Recording status */}
        <div className="mt-4 px-2">
          <h3 className="text-sm font-medium tracking-wide sm:text-base">
            {recording
              ? "Listening to your voice"
              : audioFile
                ? "Recording captured"
                : "Speak to JARVIS"}
          </h3>

          <p className="mt-1.5 text-xs text-neutral-500 sm:mt-2">
            {recording
              ? `Recording in progress · ${formatTime(recordingTime)}`
              : audioFile
                ? "Your audio is ready to transmit."
                : "Press the microphone to start a conversation"}
          </p>
        </div>

        {recording && (
          <div className="mt-4 flex items-center gap-2 rounded-full border border-neutral-700 bg-neutral-900 px-4 py-2">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />

            <span className="text-[10px] tracking-widest">
              REC {formatTime(recordingTime)}
            </span>

            <button
              type="button"
              onClick={stopRecording}
              className="ml-2 text-[10px] font-bold text-neutral-400 hover:text-white"
            >
              STOP
            </button>
          </div>
        )}
      </div>

      {/* Recorded audio preview */}
      {audioPreview && (
        <div className="relative mb-4 rounded-2xl border border-neutral-800 bg-neutral-950 p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <AudioLines size={17} className="shrink-0 text-white" />

              <span className="truncate text-xs text-neutral-300">
                {audioFile?.name || "Recording"}
              </span>
            </div>

            <button
              type="button"
              onClick={deleteRecording}
              aria-label="Delete recording"
              className="shrink-0 text-neutral-400 transition hover:text-white"
            >
              <Trash2 size={18} />
            </button>
          </div>

          <audio controls src={audioPreview} className="h-9 w-full" />
        </div>
      )}

      {/* File attachments */}
      {files.length > 0 && (
        <div className="relative mb-4 flex flex-wrap gap-2">
          {files.map((file, index) => (
            <div
              key={`${file.name}-${index}`}
              className="flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2"
            >
              {file.type.startsWith("image/") ? (
                <ImageIcon size={16} className="shrink-0 text-white" />
              ) : (
                <FileText size={16} className="shrink-0 text-white" />
              )}

              <div className="min-w-0">
                <p className="max-w-28 truncate text-[11px] text-neutral-300 sm:max-w-36">
                  {file.name}
                </p>

                <p className="text-[9px] text-neutral-500">
                  {formatSize(file.size)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => removeFile(index)}
                className="shrink-0 text-neutral-500 hover:text-white"
                aria-label={`Remove ${file.name}`}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Text composer */}
      <div className="relative overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 transition focus-within:border-neutral-500">
        <textarea
          ref={textareaRef}
          value={message}
          onChange={handleTextChange}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              handleSend();
            }
          }}
          placeholder="Or type your instructions..."
          rows={2}
          className="max-h-[130px] min-h-[60px] w-full resize-none bg-transparent px-3.5 pt-3.5 text-sm text-white outline-none placeholder:text-neutral-600 sm:min-h-[65px] sm:px-4 sm:pt-4"
        />

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-neutral-800 px-3 py-2.5 sm:gap-3 sm:py-3">
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,audio/*,.pdf,.doc,.docx,.txt"
              onChange={handleFiles}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
              title="Attach files"
            >
              <Paperclip size={18} />
            </button>

            <span className="hidden text-[10px] text-neutral-600 sm:block">
              TEXT & MULTIMEDIA INPUT
            </span>
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={
              loading ||
              recording ||
              (!message.trim() && files.length === 0 && !audioFile)
            }
            className="flex h-9 items-center gap-2 rounded-xl bg-white px-4 text-xs font-bold tracking-widest text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40 sm:h-10 sm:px-5"
          >
            {loading ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-black/20 border-t-black" />
            ) : (
              <Send size={15} />
            )}

            {loading ? "SENDING" : "TRANSMIT"}
          </button>
        </div>
      </div>

      {/* Footer */}
      <footer className="relative mt-4 flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-[9px] tracking-[0.2em] text-neutral-600">
          J.A.R.V.I.S. // AI CORE
        </span>

        <span className="text-[9px] tracking-[0.2em] text-neutral-600">
          SYSTEM {recording ? "RECORDING" : "READY"}
        </span>
      </footer>

      {/* Hacking animations */}
      <style>{`
        .jarvis-grid {
          background-image:
            linear-gradient(rgba(255,255,255,0.13) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.13) 1px, transparent 1px);
          background-size: 32px 32px;
          mask-image: linear-gradient(to bottom, black, transparent);
        }

        .jarvis-scan {
          height: 1px;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255,255,255,0.65),
            transparent
          );
          animation: jarvis-scan 7s linear infinite;
        }

        .jarvis-orbit {
          animation: jarvis-rotate 14s linear infinite;
        }

        .jarvis-ring {
          animation: jarvis-pulse 1.8s ease-out infinite;
        }

        .jarvis-ring-delay {
          animation: jarvis-pulse 1.8s ease-out infinite 0.6s;
        }

        @keyframes jarvis-rotate {
          to { transform: rotate(360deg); }
        }

        @keyframes jarvis-pulse {
          0% {
            transform: scale(1);
            opacity: 0.8;
          }
          100% {
            transform: scale(1.2);
            opacity: 0;
          }
        }

        @keyframes jarvis-scan {
          0% { transform: translateY(0); }
          100% { transform: translateY(450px); }
        }

        @media (prefers-reduced-motion: reduce) {
          .jarvis-mono *,
          .jarvis-mono *::before,
          .jarvis-mono *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
          }
        }
      `}</style>
    </section>
  );
}