const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

loadDotEnv();

const PORT = Number(process.env.FEEDBACK_SERVER_PORT || 8787);
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const OPENAI_TRANSCRIBE_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe";
const TRANSCRIBE_PROVIDER = (process.env.TRANSCRIBE_PROVIDER || "tencent").toLowerCase();
const TENCENT_APP_ID = process.env.TENCENT_APP_ID || process.env.TENCENT_ASR_APP_ID;
const TENCENT_SECRET_ID = process.env.TENCENT_SECRET_ID;
const TENCENT_SECRET_KEY = process.env.TENCENT_SECRET_KEY;
const TENCENT_ASR_REGION = process.env.TENCENT_ASR_REGION || "ap-shanghai";
const TENCENT_ASR_ENGINE = process.env.TENCENT_ASR_ENGINE || "16k_zh";
const TENCENT_ASR_VOICE_FORMAT = process.env.TENCENT_ASR_VOICE_FORMAT || "pcm";
const TENCENT_ASR_VAD_SILENCE_TIME = Number(process.env.TENCENT_ASR_VAD_SILENCE_TIME || 1000);

const server = http.createServer(async (req, res) => {
  setCors(res);
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, {
      ok: true,
      provider: "deepseek",
      model: DEEPSEEK_MODEL,
      hasApiKey: Boolean(DEEPSEEK_API_KEY),
      transcription: {
        provider: TRANSCRIBE_PROVIDER,
        model: TRANSCRIBE_PROVIDER === "tencent" ? TENCENT_ASR_ENGINE : OPENAI_TRANSCRIBE_MODEL,
        hasApiKey: TRANSCRIBE_PROVIDER === "tencent"
          ? Boolean(TENCENT_SECRET_ID && TENCENT_SECRET_KEY)
          : Boolean(OPENAI_API_KEY),
        hasAppId: TRANSCRIBE_PROVIDER === "tencent" ? Boolean(TENCENT_APP_ID) : true,
        stream: TRANSCRIBE_PROVIDER === "tencent" ? "websocket" : "unavailable"
      }
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/transcribe") {
    await handleTranscription(req, res);
    return;
  }

  if (req.method !== "POST" || url.pathname !== "/api/feedback") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (!DEEPSEEK_API_KEY) {
    sendJson(res, 500, {
      error: "Missing DEEPSEEK_API_KEY. Copy .env.example to .env and set your key."
    });
    return;
  }

  try {
    const body = await readJson(req);
    const { question, answer } = body;
    if (!question || !answer || String(answer).trim().length < 8) {
      sendJson(res, 400, { error: "question and answer are required" });
      return;
    }

    const feedback = await requestDeepSeekFeedback(question, answer);
    sendJson(res, 200, { feedback, provider: "deepseek", model: DEEPSEEK_MODEL });
  } catch (error) {
    sendJson(res, 502, {
      error: "DeepSeek feedback request failed",
      message: error.message
    });
  }
});

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname !== "/api/transcribe/stream") {
    socket.destroy();
    return;
  }
  handleTranscriptionStream(req, socket, head, url).catch((error) => {
    try {
      socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
    } catch {}
    socket.destroy(error);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`DeepSeek feedback server listening on http://127.0.0.1:${PORT}`);
});

async function handleTranscriptionStream(req, socket, head, url) {
  const client = acceptBrowserWebSocket(req, socket, head);
  if (TRANSCRIBE_PROVIDER !== "tencent") {
    client.sendJson({
      type: "error",
      message: "Realtime streaming currently requires TRANSCRIBE_PROVIDER=tencent."
    });
    client.close();
    return;
  }

  if (!TENCENT_APP_ID || !TENCENT_SECRET_ID || !TENCENT_SECRET_KEY) {
    client.sendJson({
      type: "error",
      message: "Missing Tencent realtime ASR credentials. Set TENCENT_APP_ID, TENCENT_SECRET_ID and TENCENT_SECRET_KEY in .env."
    });
    client.close();
    return;
  }

  const voiceId = `interview-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const tencentUrl = buildTencentRealtimeAsrUrl({
    voiceId,
    sampleRate: Number(url.searchParams.get("sampleRate") || 16000)
  });
  const tencentSocket = new WebSocket(tencentUrl);
  const pendingAudio = [];
  let tencentOpen = false;
  let clientClosed = false;

  client.onBinary = (audio) => {
    if (clientClosed || !audio.length) return;
    if (tencentOpen && tencentSocket.readyState === WebSocket.OPEN) {
      tencentSocket.send(audio);
      return;
    }
    if (pendingAudio.length < 80) {
      pendingAudio.push(audio);
    }
  };

  client.onText = (message) => {
    const payload = safeJsonParse(message);
    if (payload?.type !== "end") return;
    if (tencentOpen && tencentSocket.readyState === WebSocket.OPEN) {
      tencentSocket.send(JSON.stringify({ type: "end" }));
    }
  };

  client.onClose = () => {
    clientClosed = true;
    if (tencentSocket.readyState === WebSocket.OPEN || tencentSocket.readyState === WebSocket.CONNECTING) {
      tencentSocket.close();
    }
  };

  tencentSocket.addEventListener("open", () => {
    tencentOpen = true;
    client.sendJson({ type: "ready", provider: "tencent", model: TENCENT_ASR_ENGINE });
    while (pendingAudio.length && tencentSocket.readyState === WebSocket.OPEN) {
      tencentSocket.send(pendingAudio.shift());
    }
  });

  tencentSocket.addEventListener("message", async (event) => {
    const raw = await webSocketMessageToString(event.data);
    const normalized = normalizeTencentStreamMessage(raw);
    if (normalized) {
      client.sendJson(normalized);
    }
  });

  tencentSocket.addEventListener("error", () => {
    client.sendJson({
      type: "error",
      message: "Tencent realtime ASR WebSocket connection failed."
    });
  });

  tencentSocket.addEventListener("close", () => {
    tencentOpen = false;
    client.sendJson({ type: "closed" });
    client.close();
  });
}

function buildTencentRealtimeAsrUrl({ voiceId, sampleRate }) {
  const host = "asr.cloud.tencent.com";
  const pathName = `/asr/v2/${TENCENT_APP_ID}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const expired = timestamp + 24 * 60 * 60;
  const params = {
    convert_num_mode: "1",
    engine_model_type: TENCENT_ASR_ENGINE,
    expired: String(expired),
    filter_dirty: "0",
    filter_modal: "0",
    filter_punc: "0",
    needvad: "1",
    nonce: String(Math.floor(Math.random() * 1000000000)),
    secretid: TENCENT_SECRET_ID,
    timestamp: String(timestamp),
    vad_silence_time: String(TENCENT_ASR_VAD_SILENCE_TIME),
    voice_format: getTencentRealtimeVoiceFormat(TENCENT_ASR_VOICE_FORMAT, sampleRate),
    voice_id: voiceId,
    word_info: "0"
  };
  const query = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  const signSource = `${host}${pathName}?${query}`;
  const signature = encodeURIComponent(hmacSha1(TENCENT_SECRET_KEY, signSource, "base64"));
  return `wss://${signSource}&signature=${signature}`;
}

function getTencentRealtimeVoiceFormat(format, sampleRate) {
  const normalized = String(format || "").toLowerCase();
  if (/^\d+$/.test(normalized)) return normalized;
  if (normalized.includes("mp3")) return "8";
  if (normalized.includes("opus")) return "10";
  if (normalized.includes("silk")) return "6";
  if (normalized.includes("speex")) return "4";
  return sampleRate === 8000 ? "1" : "1";
}

function normalizeTencentStreamMessage(raw) {
  const payload = safeJsonParse(raw);
  if (!payload) return null;
  if (payload.code && payload.code !== 0) {
    return { type: "error", message: payload.message || `Tencent ASR error ${payload.code}` };
  }

  const result = payload.result || payload.Result || {};
  const text = String(
    result.voice_text_str
      || result.text
      || payload.voice_text_str
      || payload.text
      || ""
  ).trim();
  if (!text) return null;

  const sliceType = Number(result.slice_type ?? result.sliceType ?? payload.slice_type ?? payload.sliceType ?? -1);
  return {
    type: "result",
    text,
    final: sliceType === 2 || payload.final === 1 || payload.is_final === 1 || payload.isFinal === true,
    index: result.index ?? payload.index ?? null
  };
}

async function webSocketMessageToString(data) {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  if (data && typeof data.text === "function") return data.text();
  return String(data || "");
}

function acceptBrowserWebSocket(req, socket, head) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    throw new Error("Missing Sec-WebSocket-Key");
  }

  const acceptKey = crypto
    .createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write([
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${acceptKey}`,
    "\r\n"
  ].join("\r\n"));

  const client = {
    buffer: Buffer.alloc(0),
    closed: false,
    onBinary: null,
    onText: null,
    onClose: null,
    sendJson(value) {
      if (!this.closed) sendWebSocketFrame(socket, Buffer.from(JSON.stringify(value)), 1);
    },
    close(code = 1000, reason = "") {
      if (this.closed) return;
      this.closed = true;
      const reasonBuffer = Buffer.from(reason);
      const payload = Buffer.alloc(2 + reasonBuffer.length);
      payload.writeUInt16BE(code, 0);
      reasonBuffer.copy(payload, 2);
      sendWebSocketFrame(socket, payload, 8);
      socket.end();
    }
  };

  socket.on("data", (chunk) => readBrowserWebSocketFrames(client, socket, chunk));
  socket.on("close", () => {
    client.closed = true;
    if (client.onClose) client.onClose();
  });
  socket.on("error", () => {
    client.closed = true;
    if (client.onClose) client.onClose();
  });
  if (head?.length) readBrowserWebSocketFrames(client, socket, head);
  return client;
}

function readBrowserWebSocketFrames(client, socket, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);
  while (client.buffer.length >= 2) {
    const first = client.buffer[0];
    const second = client.buffer[1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let length = second & 0x7f;
    let offset = 2;

    if (length === 126) {
      if (client.buffer.length < offset + 2) return;
      length = client.buffer.readUInt16BE(offset);
      offset += 2;
    } else if (length === 127) {
      if (client.buffer.length < offset + 8) return;
      length = Number(client.buffer.readBigUInt64BE(offset));
      offset += 8;
    }

    const maskOffset = offset;
    if (masked) offset += 4;
    if (client.buffer.length < offset + length) return;

    let payload = client.buffer.subarray(offset, offset + length);
    if (masked) {
      const mask = client.buffer.subarray(maskOffset, maskOffset + 4);
      payload = Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]));
    }
    client.buffer = client.buffer.subarray(offset + length);

    if (opcode === 8) {
      client.close();
      if (client.onClose) client.onClose();
      return;
    }
    if (opcode === 9) {
      sendWebSocketFrame(socket, payload, 10);
      continue;
    }
    if (opcode === 1 && client.onText) {
      client.onText(payload.toString("utf8"));
    } else if (opcode === 2 && client.onBinary) {
      client.onBinary(payload);
    }
  }
}

function sendWebSocketFrame(socket, payload, opcode = 1) {
  if (socket.destroyed) return;
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

async function handleTranscription(req, res) {
  if (TRANSCRIBE_PROVIDER === "tencent" && (!TENCENT_SECRET_ID || !TENCENT_SECRET_KEY)) {
    sendJson(res, 500, {
      error: "Missing Tencent ASR credentials",
      message: "Set TENCENT_SECRET_ID and TENCENT_SECRET_KEY in .env to enable Tencent Cloud transcription."
    });
    return;
  }

  if (TRANSCRIBE_PROVIDER !== "tencent" && !OPENAI_API_KEY) {
    sendJson(res, 500, {
      error: "Missing OPENAI_API_KEY",
      message: "Set OPENAI_API_KEY in .env to enable stable realtime transcription."
    });
    return;
  }

  try {
    const audio = await readRaw(req, 25 * 1024 * 1024);
    if (!audio.length) {
      sendJson(res, 400, { error: "Missing audio payload" });
      return;
    }

    const request = {
      audio,
      contentType: req.headers["content-type"] || "audio/pcm",
      language: req.headers["x-audio-language"] || "zh",
      prompt: decodeHeaderValue(req.headers["x-transcription-prompt"] || ""),
      sampleRate: Number(req.headers["x-audio-sample-rate"] || 16000)
    };
    const text = TRANSCRIBE_PROVIDER === "tencent"
      ? await requestTencentTranscription(request)
      : await requestAudioTranscription(request);
    sendJson(res, 200, {
      text,
      provider: TRANSCRIBE_PROVIDER,
      model: TRANSCRIBE_PROVIDER === "tencent" ? TENCENT_ASR_ENGINE : OPENAI_TRANSCRIBE_MODEL
    });
  } catch (error) {
    sendJson(res, 502, {
      error: "Audio transcription failed",
      message: error.message
    });
  }
}

async function requestAudioTranscription({ audio, contentType, language, prompt }) {
  const form = new FormData();
  const blob = new Blob([audio], { type: contentType || "audio/webm" });
  form.append("file", blob, "answer-chunk.webm");
  form.append("model", OPENAI_TRANSCRIBE_MODEL);
  form.append("language", String(language || "zh"));
  form.append("response_format", "json");
  if (prompt) form.append("prompt", String(prompt).slice(0, 800));

  const response = await fetch(`${OPENAI_BASE_URL}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: form
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message || `HTTP ${response.status}`);
  }
  return String(payload.text || "").trim();
}

async function requestTencentTranscription({ audio, contentType, sampleRate }) {
  const service = "asr";
  const host = "asr.tencentcloudapi.com";
  const action = "SentenceRecognition";
  const version = "2019-06-14";
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const voiceFormat = inferTencentVoiceFormat(contentType);
  if (!voiceFormat) {
    throw new Error(`Tencent ASR does not support audio type: ${contentType || "unknown"}`);
  }
  const payload = JSON.stringify({
    ProjectId: 0,
    SubServiceType: 2,
    EngSerViceType: TENCENT_ASR_ENGINE,
    SourceType: 1,
    VoiceFormat: voiceFormat,
    Data: audio.toString("base64"),
    DataLen: audio.length,
    FilterPunc: 0,
    ConvertNumMode: 1,
    ...(voiceFormat === "pcm" && sampleRate === 8000 ? { InputSampleRate: 8000 } : {})
  });

  const authorization = makeTencentAuthorization({
    action,
    date,
    host,
    payload,
    service,
    timestamp
  });

  const response = await fetch(`https://${host}`, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json; charset=utf-8",
      Host: host,
      "X-TC-Action": action,
      "X-TC-Timestamp": String(timestamp),
      "X-TC-Version": version,
      "X-TC-Region": TENCENT_ASR_REGION
    },
    body: payload
  });

  const data = await response.json().catch(() => ({}));
  const tencentError = data.Response?.Error;
  if (!response.ok || tencentError) {
    throw new Error(tencentError?.Message || `Tencent ASR HTTP ${response.status}`);
  }
  return String(data.Response?.Result || "").trim();
}

function makeTencentAuthorization({ action, date, host, payload, service, timestamp }) {
  const algorithm = "TC3-HMAC-SHA256";
  const httpRequestMethod = "POST";
  const canonicalUri = "/";
  const canonicalQueryString = "";
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const hashedRequestPayload = sha256(payload);
  const canonicalRequest = [
    httpRequestMethod,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    hashedRequestPayload
  ].join("\n");
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    algorithm,
    timestamp,
    credentialScope,
    sha256(canonicalRequest)
  ].join("\n");
  const secretDate = hmac(`TC3${TENCENT_SECRET_KEY}`, date);
  const secretService = hmac(secretDate, service);
  const secretSigning = hmac(secretService, "tc3_request");
  const signature = hmac(secretSigning, stringToSign, "hex");

  return `${algorithm} Credential=${TENCENT_SECRET_ID}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

function inferTencentVoiceFormat(contentType) {
  const normalized = String(contentType || "").toLowerCase();
  if (normalized.includes("webm")) return null;
  if (normalized.includes("wav")) return "wav";
  if (normalized.includes("mp3")) return "mp3";
  if (normalized.includes("m4a")) return "m4a";
  if (normalized.includes("aac")) return "aac";
  if (normalized.includes("pcm")) return "pcm";
  return TENCENT_ASR_VOICE_FORMAT;
}

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key, value, encoding) {
  return crypto.createHmac("sha256", key).update(value, "utf8").digest(encoding);
}

function hmacSha1(key, value, encoding) {
  return crypto.createHmac("sha1", key).update(value, "utf8").digest(encoding);
}

async function requestDeepSeekFeedback(question, answer) {
  const response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "你是 AI 产品经理面试表达训练教练。",
            "请只输出合法 JSON，不要输出 Markdown。",
            "评分严格但鼓励，建议必须具体可执行。",
            "不要编造用户没有提供的真实业务数字；如果缺数据，只建议可补充的数据类型。"
          ].join("\n")
        },
        {
          role: "user",
          content: JSON.stringify({
            instruction: "请基于题目和用户回答生成中文 JSON 反馈。",
            question,
            answer,
            schema: {
              total: "0-100 number",
              scores: {
                conclusion: "0-100 number",
                structure: "0-100 number",
                logic: "0-100 number",
                quantification: "0-100 number",
                fit: "0-100 number",
                concise: "0-100 number"
              },
              diagnosis: "一句话总评",
              issues: ["主要问题，2-3条"],
              suggestions: ["优化建议，2-3条"],
              optimized: "优化后的参考答案，保留用户原经历，不编造具体数字",
              followups: ["可追问问题，1-2条"]
            }
          })
        }
      ]
    })
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message || `HTTP ${response.status}`);
  }

  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("DeepSeek response missing message content");
  }

  return normalizeFeedback(JSON.parse(content));
}

function normalizeFeedback(raw) {
  const scores = raw.scores || {};
  const normalizedScores = {
    conclusion: clamp(scores.conclusion),
    structure: clamp(scores.structure),
    logic: clamp(scores.logic),
    quantification: clamp(scores.quantification),
    fit: clamp(scores.fit),
    concise: clamp(scores.concise)
  };
  const computedTotal = averageScore(Object.values(normalizedScores));
  const rawTotal = clamp(raw.total);

  return {
    source: "deepseek",
    total: rawTotal > 0 || computedTotal === 0 ? rawTotal : computedTotal,
    scores: normalizedScores,
    diagnosis: String(raw.diagnosis || "已生成 AI 反馈。"),
    issues: normalizeList(raw.issues, ["回答需要进一步补充结构和证据。"], 3),
    suggestions: normalizeList(raw.suggestions, ["优先补充结论、行动和结果指标。"], 3),
    optimized: String(raw.optimized || "建议按结论、原因、案例、回扣岗位的结构重新组织回答。"),
    followups: normalizeList(raw.followups, ["你能否用一个具体例子证明？"], 2)
  };
}

function averageScore(values) {
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, score) => sum + score, 0) / values.length);
}

function normalizeList(value, fallback, max) {
  if (!Array.isArray(value)) return fallback;
  const clean = value.map((item) => String(item).trim()).filter(Boolean);
  return clean.length ? clean.slice(0, max) : fallback;
}

function clamp(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 64_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(data || "{}"));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function readRaw(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Audio payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function decodeHeaderValue(value) {
  try {
    return decodeURIComponent(String(value || ""));
  } catch {
    return "";
  }
}

function safeJsonParse(value) {
  try {
    return JSON.parse(String(value || ""));
  } catch {
    return null;
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Audio-Language,X-Audio-Sample-Rate,X-Transcription-Prompt");
}

function loadDotEnv() {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const index = trimmed.indexOf("=");
    if (index < 0) return;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  });
}
