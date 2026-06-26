import { scoreLabels } from "../data/questions";

const DEFAULT_FEEDBACK_API_URL = "http://127.0.0.1:8787";
const FEEDBACK_API_URL = process.env.EXPO_PUBLIC_FEEDBACK_API_URL || DEFAULT_FEEDBACK_API_URL;
const scoreKeys = scoreLabels.map(([key]) => key);

export async function requestAiFeedback(question, answer) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${FEEDBACK_API_URL}/api/feedback`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ question, answer }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error?.message || `AI feedback failed: ${response.status}`);
    }
    if (!data.feedback) {
      throw new Error("AI feedback response is missing feedback");
    }
    return normalizeAiFeedback(data.feedback);
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestAudioTranscription(audioBlob, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(`${FEEDBACK_API_URL}/api/transcribe`, {
      method: "POST",
      headers: {
        "Content-Type": options.mimeType || audioBlob.type || "audio/webm",
        "X-Audio-Language": options.language || "zh",
        "X-Audio-Sample-Rate": String(options.sampleRate || 16000),
        "X-Transcription-Prompt": encodeHeaderValue(options.prompt || "")
      },
      body: audioBlob,
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || data.error || `Transcription failed: ${response.status}`);
    }
    return String(data.text || "").trim();
  } finally {
    clearTimeout(timeout);
  }
}

function encodeHeaderValue(value) {
  return encodeURIComponent(String(value)).slice(0, 1800);
}

export function getFeedbackApiUrl() {
  return FEEDBACK_API_URL;
}

export function getTranscriptionStreamUrl(options = {}) {
  const url = new URL(`${FEEDBACK_API_URL}/api/transcribe/stream`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("language", options.language || "zh");
  url.searchParams.set("sampleRate", String(options.sampleRate || 16000));
  if (options.prompt) {
    url.searchParams.set("prompt", String(options.prompt).slice(0, 800));
  }
  return url.toString();
}

function normalizeAiFeedback(feedback) {
  const scores = normalizeScores(feedback.scores);
  const computedTotal = averageScore(scores);
  const rawTotal = clampScore(feedback.total);

  return {
    ...feedback,
    source: feedback.source || "deepseek",
    total: rawTotal > 0 || computedTotal === 0 ? rawTotal : computedTotal,
    scores
  };
}

function normalizeScores(rawScores = {}) {
  return Object.fromEntries(scoreKeys.map((key) => [key, clampScore(rawScores[key])]));
}

function averageScore(scores) {
  const values = Object.values(scores);
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, score) => sum + score, 0) / values.length);
}

function clampScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}
