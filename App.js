import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View
} from "react-native";
import { AudioModule, RecordingPresets, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import {
  ArrowLeft,
  BookOpen,
  ChartColumn,
  CheckCircle2,
  Heart,
  Library,
  Pause,
  Play,
  Plus,
  RotateCw,
  Sparkles,
  UserRound
} from "lucide-react-native";

import { questions, scoreLabels } from "./src/data/questions";
import { getTranscriptionStreamUrl, requestAiFeedback, requestAudioTranscription } from "./src/lib/api";
import { createFeedback } from "./src/lib/feedback";
import { loadTrainingState, saveTrainingState } from "./src/lib/storage";

const tabs = [
  { key: "today", icon: "practice", label: "训练" },
  { key: "library", icon: "library", label: "题库" },
  { key: "profile", icon: "profile", label: "我的" }
];

const trainingQuestionPoolSize = 5;

function appendTranscriptText(current, nextText) {
  const currentText = String(current || "").trimEnd();
  const cleanNext = String(nextText || "").trim();
  if (!cleanNext) return currentText;
  if (currentText.endsWith(cleanNext)) return currentText;
  const needsSpace = /[A-Za-z0-9]$/.test(currentText) && /^[A-Za-z0-9]/.test(cleanNext);
  return `${currentText}${needsSpace ? " " : ""}${cleanNext}`;
}

function normalizeMeteringDb(metering) {
  if (!Number.isFinite(metering)) return 0;
  return Math.max(0, Math.min(1, (metering + 58) / 48));
}

function calculatePcmLevel(samples) {
  if (!samples?.length) return 0;
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) {
    sum += samples[index] * samples[index];
  }
  const rms = Math.sqrt(sum / samples.length);
  const gated = Math.max(0, rms - 0.012);
  return Math.min(1, Math.pow(gated * 6.5, 0.72));
}

export default function App() {
  const { height: windowHeight } = useWindowDimensions();
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true
  });
  const recorderState = useAudioRecorderState(recorder, 80);
  const webRecorderRef = useRef(null);
  const webChunksRef = useRef([]);
  const webAudioContextRef = useRef(null);
  const webAudioProcessorRef = useRef(null);
  const webAudioSourceRef = useRef(null);
  const webChunkIndexRef = useRef(0);
  const webTranscriptionSocketRef = useRef(null);
  const webStreamOpenRef = useRef(false);
  const webPcmChunksRef = useRef([]);
  const webPcmSampleCountRef = useRef(0);
  const webRecordedPcmChunksRef = useRef([]);
  const webRecordedPcmSampleCountRef = useRef(0);
  const webTranscriptionUnavailableRef = useRef(false);
  const webRecognitionRef = useRef(null);
  const mainScrollRef = useRef(null);
  const [activeTab, setActiveTab] = useState("today");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [overrideQuestionId, setOverrideQuestionId] = useState(null);
  const [answer, setAnswer] = useState("");
  const [records, setRecords] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [customQuestions, setCustomQuestions] = useState([]);
  const [importDraft, setImportDraft] = useState("");
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [latestRecord, setLatestRecord] = useState(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingStarting, setRecordingStarting] = useState(false);
  const [transcriptionLoading, setTranscriptionLoading] = useState(false);
  const [audioUri, setAudioUri] = useState(null);
  const [, setTranscriptStatus] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [filter, setFilter] = useState("全部");
  const tabMotion = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (Platform.OS === "web" || !isRecording) return;
    const nextLevel = normalizeMeteringDb(recorderState.metering);
    setAudioLevel((current) => current * 0.38 + nextLevel * 0.62);
  }, [isRecording, recorderState.metering]);

  const allQuestions = useMemo(() => [...questions, ...customQuestions], [customQuestions]);
  const dailyQuestions = useMemo(() => allQuestions.slice(0, trainingQuestionPoolSize), [allQuestions]);
  const currentQuestion = useMemo(() => {
    if (overrideQuestionId) {
      return allQuestions.find((question) => question.id === overrideQuestionId) || dailyQuestions[0];
    }
    return dailyQuestions[currentIndex % dailyQuestions.length];
  }, [allQuestions, currentIndex, dailyQuestions, overrideQuestionId]);

  const stats = useMemo(() => buildStats(records), [records]);
  const filteredQuestions = useMemo(() => {
    if (filter === "全部") return allQuestions;
    if (filter === "收藏") return allQuestions.filter((question) => favorites.includes(question.id));
    if (filter === "自定义") return allQuestions.filter((question) => question.source === "custom");
    return allQuestions.filter((question) => question.category === filter || question.difficulty === filter || question.tags.includes(filter));
  }, [allQuestions, favorites, filter]);

  useEffect(() => {
    loadTrainingState().then((saved) => {
      setRecords(saved.records);
      setAnswers(saved.answers);
      setFavorites(saved.favorites);
      setCustomQuestions(saved.customQuestions || []);
    });
  }, []);

  useEffect(() => {
    saveTrainingState({ records, answers, favorites, customQuestions }).catch(() => {});
  }, [records, answers, favorites, customQuestions]);

  useEffect(() => {
    if (activeTab === "library") {
      mainScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [activeTab, showImportPanel]);

  useEffect(() => {
    tabMotion.setValue(0);
    Animated.timing(tabMotion, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    }).start();
  }, [activeTab, tabMotion]);

  const tabMotionStyle = {
    opacity: tabMotion,
    transform: [
      {
        translateY: tabMotion.interpolate({
          inputRange: [0, 1],
          outputRange: [12, 0]
        })
      }
    ]
  };
  const contentStyle = [
    styles.content,
    activeTab === "today" && styles.trainingContent,
    activeTab === "today" && { minHeight: Math.max(700, windowHeight - 4) },
    activeTab === "library" && showImportPanel && styles.secondaryContent
  ];
  const trainingHeroTop = Math.max(100, Math.min(260, windowHeight * 0.2));

  async function submitAnswer() {
    if (answer.trim().length < 8) {
      Alert.alert("还没有识别到完整回答", "先开口说一段回答，系统识别到内容后就可以生成反馈。");
      return;
    }
    if (feedbackLoading) return;

    setFeedbackLoading(true);
    let feedback;
    let feedbackSource = "DeepSeek";
    try {
      feedback = await requestAiFeedback(currentQuestion, answer.trim());
    } catch (error) {
      feedback = createFeedback(currentQuestion, answer.trim());
      feedbackSource = "本地评分";
      Alert.alert("AI 接口暂不可用", "已先使用本地评分兜底。请确认 DeepSeek 反馈服务已启动，并配置 DEEPSEEK_API_KEY。");
    } finally {
      setFeedbackLoading(false);
    }

    const record = {
      id: `${Date.now()}`,
      questionId: currentQuestion.id,
      questionTitle: currentQuestion.title,
      category: currentQuestion.category,
      difficulty: currentQuestion.difficulty,
      tags: currentQuestion.tags,
      framework: currentQuestion.framework,
      answer: answer.trim(),
      feedback,
      feedbackSource,
      audioUri,
      mode: audioUri ? "语音" : "文字",
      createdAt: new Date().toISOString()
    };

    setRecords((items) => [record, ...items]);
    setLatestRecord(record);
  }

  async function transcribeCompletedRecording(audioBlob, mimeType) {
    setTranscriptionLoading(true);
    try {
      const text = await requestAudioTranscription(audioBlob, {
        language: "zh",
        mimeType,
        prompt: `${currentQuestion.title}。请转写完整的中文面试回答，保留关键数字和产品名称。`
      });
      if (text) {
        setAnswer(text);
      } else {
        Alert.alert("暂未识别出文字", "录音已经保存，你可以回听后手动填写回答。");
      }
    } catch {
      Alert.alert("录音转写暂不可用", "录音已经保存，你仍可以回听并手动填写回答。");
    } finally {
      setLiveTranscript("");
      setTranscriptionLoading(false);
    }
  }

  async function toggleRecording() {
    if (Platform.OS === "web") {
      await toggleWebRecording();
      return;
    }

    try {
      if (isRecording) {
        await recorder.stop();
        setIsRecording(false);
        setAudioLevel(0);
        const uri = recorder.uri;
        setAudioUri(uri);
        if (uri) {
          const response = await fetch(uri);
          const blob = await response.blob();
          await transcribeCompletedRecording(blob, blob.type || "audio/m4a");
        }
        return;
      }

      const status = await AudioModule.requestRecordingPermissionsAsync();
      if (!status.granted) {
        Alert.alert("需要麦克风权限", "开启权限后才能进行语音作答训练。");
        return;
      }
      await recorder.prepareToRecordAsync();
      recorder.record();
      setAnswer("");
      setLiveTranscript("");
      setAudioUri(null);
      setAudioLevel(0);
      setTranscriptionLoading(false);
      setIsRecording(true);
    } catch {
      setIsRecording(false);
      setAudioLevel(0);
      Alert.alert("录音失败", "请检查麦克风权限，或切换为文字输入。");
    }
  }

  async function toggleWebRecording() {
    try {
      if (recordingStarting) return;
      if (isRecording && webRecorderRef.current) {
        if (webRecognitionRef.current) {
          webRecognitionRef.current.stop();
        }
        stopStableTranscription();
        webRecorderRef.current.stop();
        return;
      }

      if (!globalThis.navigator?.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
        setTranscriptStatus("当前浏览器不支持网页录音，请使用 Chrome / Edge，或切换到手机 Expo Go。");
        Alert.alert("当前浏览器不支持录音", "请使用 Chrome / Edge，或在手机 Expo Go 中录音。");
        return;
      }

      setRecordingStarting(true);
      setAnswer("");
      setLiveTranscript("");
      setAudioUri(null);
      setAudioLevel(0);
      setTranscriptionLoading(false);
      setTranscriptStatus("正在请求麦克风权限，请在浏览器提示中选择允许。");
      const stream = await globalThis.navigator.mediaDevices.getUserMedia({ audio: true });
      const recorderInstance = new globalThis.MediaRecorder(stream);
      webChunksRef.current = [];
      webRecordedPcmChunksRef.current = [];
      webRecordedPcmSampleCountRef.current = 0;
      webChunkIndexRef.current = 0;
      webTranscriptionUnavailableRef.current = false;
      webRecorderRef.current = recorderInstance;
      startStableTranscription(stream);

      recorderInstance.ondataavailable = (event) => {
        if (event.data?.size > 0) {
          webChunksRef.current.push(event.data);
        }
      };

      recorderInstance.onstop = async () => {
        const blob = new Blob(webChunksRef.current, { type: recorderInstance.mimeType || "audio/webm" });
        const recordedPcm = mergeInt16Chunks(webRecordedPcmChunksRef.current, webRecordedPcmSampleCountRef.current);
        const transcriptionBlob = createWavBlob(recordedPcm, 16000);
        const uri = URL.createObjectURL(blob);
        stream.getTracks().forEach((track) => track.stop());
        setAudioUri(uri);
        setIsRecording(false);
        setAudioLevel(0);
        setTranscriptStatus("录音已完成，可以直接生成反馈。");
        webRecorderRef.current = null;
        webRecordedPcmChunksRef.current = [];
        webRecordedPcmSampleCountRef.current = 0;
        await transcribeCompletedRecording(transcriptionBlob, "audio/wav");
      };

      recorderInstance.start(1000);
      setTranscriptStatus("正在录音并实时转写，识别内容会显示在灰色区域。");
      setIsRecording(true);
    } catch (error) {
      setIsRecording(false);
      setAudioLevel(0);
      setTranscriptStatus(getRecordingErrorMessage(error));
      Alert.alert("录音失败", "请允许浏览器使用麦克风，或检查系统麦克风权限。");
    } finally {
      setRecordingStarting(false);
    }
  }

  function startStableTranscription(stream) {
    const AudioContextCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextCtor) {
      if (!startBrowserTranscriptionFallback("当前浏览器不支持云端音频处理。")) {
        setTranscriptStatus("当前浏览器不支持实时转写；录音仍会保存。");
      }
      return;
    }

    const streamUrl = getTranscriptionStreamUrl({
      language: "zh",
      sampleRate: 16000,
      prompt: `${currentQuestion.title}。请转写中文面试回答，保留关键数字和产品名。`
    });
    const socket = new WebSocket(streamUrl);
    webTranscriptionSocketRef.current = socket;
    webStreamOpenRef.current = false;
    socket.binaryType = "arraybuffer";

    socket.onopen = () => {
      webStreamOpenRef.current = true;
      setTranscriptStatus("实时转写已连接，可以开始作答。");
    };

    socket.onmessage = (event) => {
      const payload = parseStreamMessage(event.data);
      if (!payload) return;
      if (payload.type === "ready") {
        setTranscriptStatus("实时转写已就绪，可以开始作答。");
        return;
      }
      if (payload.type === "result") {
        const text = String(payload.text || "").trim();
        if (!text) return;
        if (payload.final) {
          setAnswer((current) => appendTranscriptText(current, text));
          setLiveTranscript("");
          setTranscriptStatus("已写入稳定转写，可以继续说。");
        } else {
          setLiveTranscript(text);
          setTranscriptStatus(`正在识别：${text}`);
        }
        return;
      }
      if (payload.type === "error") {
        webTranscriptionUnavailableRef.current = true;
        if (!startBrowserTranscriptionFallback("云端实时转写暂不可用。")) {
          setTranscriptStatus(getStableTranscriptionErrorMessage(payload.message));
        }
      }
    };

    socket.onerror = () => {
      webTranscriptionUnavailableRef.current = true;
      if (!startBrowserTranscriptionFallback("未连接到云端实时转写。")) {
        setTranscriptStatus("实时转写连接失败；录音仍会保存。请确认后端服务和腾讯云 ASR 配置可用。");
      }
    };

    socket.onclose = () => {
      webStreamOpenRef.current = false;
      webTranscriptionSocketRef.current = null;
    };

    const audioContext = new AudioContextCtor();
    const source = audioContext.createMediaStreamSource(stream);
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    webAudioContextRef.current = audioContext;
    webAudioSourceRef.current = source;
    webAudioProcessorRef.current = processor;
    webPcmChunksRef.current = [];
    webPcmSampleCountRef.current = 0;

    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const nextLevel = calculatePcmLevel(input);
      setAudioLevel((current) => current * 0.34 + nextLevel * 0.66);
      if (webTranscriptionUnavailableRef.current) return;
      const pcm = downsampleTo16kPcm(input, audioContext.sampleRate);
      if (!pcm.length) return;

      webRecordedPcmChunksRef.current.push(pcm.slice());
      webRecordedPcmSampleCountRef.current += pcm.length;

      queueStreamingPcm(pcm);
    };

    source.connect(processor);
    processor.connect(audioContext.destination);
  }

  function stopStableTranscription() {
    flushPcmTranscriptionChunk();
    if (webTranscriptionSocketRef.current) {
      try {
        if (webStreamOpenRef.current) {
          webTranscriptionSocketRef.current.send(JSON.stringify({ type: "end" }));
        }
        webTranscriptionSocketRef.current.close();
      } catch {}
    }
    webTranscriptionSocketRef.current = null;
    webStreamOpenRef.current = false;
    if (webAudioProcessorRef.current) {
      webAudioProcessorRef.current.disconnect();
      webAudioProcessorRef.current.onaudioprocess = null;
    }
    if (webAudioSourceRef.current) {
      webAudioSourceRef.current.disconnect();
    }
    if (webAudioContextRef.current?.state !== "closed") {
      webAudioContextRef.current.close().catch(() => {});
    }
    webAudioProcessorRef.current = null;
    webAudioSourceRef.current = null;
    webAudioContextRef.current = null;
    webPcmChunksRef.current = [];
    webPcmSampleCountRef.current = 0;
  }

  function flushPcmTranscriptionChunk() {
    if (!webPcmChunksRef.current.length || webTranscriptionUnavailableRef.current) return;
    const pcm = mergeInt16Chunks(webPcmChunksRef.current, webPcmSampleCountRef.current);
    webPcmChunksRef.current = [];
    webPcmSampleCountRef.current = 0;
    if (pcm.length < 1600) return;

    sendStreamingPcm(pcm);
  }

  function queueStreamingPcm(pcm) {
    if (webTranscriptionUnavailableRef.current) return;
    webPcmChunksRef.current.push(pcm);
    webPcmSampleCountRef.current += pcm.length;
    while (webPcmSampleCountRef.current >= 3200) {
      const merged = mergeInt16Chunks(webPcmChunksRef.current, webPcmSampleCountRef.current);
      const packet = merged.slice(0, 3200);
      const rest = merged.slice(3200);
      webPcmChunksRef.current = rest.length ? [rest] : [];
      webPcmSampleCountRef.current = rest.length;
      sendStreamingPcm(packet);
    }
  }

  function sendStreamingPcm(pcm) {
    const socket = webTranscriptionSocketRef.current;
    if (!socket || !webStreamOpenRef.current || socket.readyState !== WebSocket.OPEN) return;
    socket.send(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
    webChunkIndexRef.current += 1;
  }

  function downsampleTo16kPcm(input, inputSampleRate) {
    const outputSampleRate = 16000;
    const ratio = inputSampleRate / outputSampleRate;
    const outputLength = Math.floor(input.length / ratio);
    const output = new Int16Array(outputLength);

    for (let index = 0; index < outputLength; index += 1) {
      const start = Math.floor(index * ratio);
      const end = Math.min(Math.floor((index + 1) * ratio), input.length);
      let sum = 0;
      let count = 0;
      for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
        sum += input[sampleIndex];
        count += 1;
      }
      const sample = Math.max(-1, Math.min(1, count ? sum / count : 0));
      output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }

    return output;
  }

  function mergeInt16Chunks(chunks, totalLength) {
    const merged = new Int16Array(totalLength);
    let offset = 0;
    chunks.forEach((chunk) => {
      merged.set(chunk, offset);
      offset += chunk.length;
    });
    return merged;
  }

  function createWavBlob(pcm, sampleRate) {
    const header = new ArrayBuffer(44);
    const view = new DataView(header);
    const writeText = (offset, text) => {
      for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
      }
    };
    const byteLength = pcm.length * 2;
    writeText(0, "RIFF");
    view.setUint32(4, 36 + byteLength, true);
    writeText(8, "WAVE");
    writeText(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeText(36, "data");
    view.setUint32(40, byteLength, true);
    return new Blob([header, pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)], { type: "audio/wav" });
  }

  function parseStreamMessage(data) {
    try {
      return JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data));
    } catch {
      return null;
    }
  }

  async function transcribeWebAudioChunk(audioBlob, mimeType, chunkIndex) {
    if (webTranscriptionUnavailableRef.current || !audioBlob?.size) return;

    try {
      const text = await requestAudioTranscription(audioBlob, {
        mimeType,
        language: "zh",
        prompt: `${currentQuestion.title}。请转写中文面试回答，保留关键数字和产品名。`
      });
      if (!text) {
        if (chunkIndex === 0) {
          setTranscriptStatus("正在录音并监听语音，暂时还没有识别到清晰文字。");
        }
        return;
      }
      setAnswer((current) => appendTranscriptText(current, text));
      setLiveTranscript("");
      setTranscriptStatus(`已转写第 ${chunkIndex + 1} 段，可继续作答。`);
    } catch (error) {
      webTranscriptionUnavailableRef.current = true;
      setTranscriptStatus(getStableTranscriptionErrorMessage(error));
    }
  }

  function getStableTranscriptionErrorMessage(error) {
    const message = String(error?.message || error || "");
    if (/Missing Tencent ASR credentials|TENCENT_SECRET_ID|TENCENT_SECRET_KEY/i.test(message)) {
      return "腾讯云实时转写未配置密钥；录音仍会保存。请在后端配置 TENCENT_SECRET_ID 和 TENCENT_SECRET_KEY。";
    }
    if (/Missing OPENAI_API_KEY|OPENAI_API_KEY/i.test(message)) {
      return "实时转写服务未配置 API Key；录音仍会保存。请在后端配置 OPENAI_API_KEY 后重启反馈服务。";
    }
    if (/401|unauthorized|invalid api key/i.test(message)) {
      return "实时转写 API Key 无效；录音仍会保存。请检查后端语音转写服务配置。";
    }
    if (/429|rate limit|quota/i.test(message)) {
      return "实时转写服务额度或频率受限；录音仍会保存。请稍后再试或检查服务额度。";
    }
    return `腾讯云实时转写暂不可用；录音仍会保存。${message ? `错误信息：${message}` : "请确认腾讯云 ASR 已开通且密钥权限可用。"}`;
  }

  function startBrowserTranscriptionFallback(reason) {
    if (webRecognitionRef.current) return true;
    const started = startWebSpeechRecognition();
    if (started) {
      setTranscriptStatus(`${reason}已自动切换到浏览器实时转写。`);
    }
    return started;
  }

  function startWebSpeechRecognition() {
    const SpeechRecognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setTranscriptStatus("当前浏览器不支持实时转写；录音仍会保存。");
      return false;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onaudiostart = () => {
      setTranscriptStatus("实时转写已启动，正在监听你的回答。");
    };

    recognition.onresult = (event) => {
      let finalTranscript = "";
      let interimTranscript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        if (event.results[index].isFinal) {
          finalTranscript += event.results[index][0].transcript;
        } else {
          interimTranscript += event.results[index][0].transcript;
        }
      }
      const finalClean = finalTranscript.trim();
      const interimClean = interimTranscript.trim();
      if (finalClean) {
        setAnswer((current) => appendTranscriptText(current, finalClean));
        setLiveTranscript(interimClean);
        setTranscriptStatus(interimClean ? `正在识别：${interimClean}` : "已记录这段回答，可以继续说。");
        return;
      }
      if (interimClean) {
        setLiveTranscript(interimClean);
        setTranscriptStatus(`正在识别：${interimClean}`);
      }
    };

    recognition.onerror = (event) => {
      setTranscriptStatus(getSpeechRecognitionErrorMessage(event?.error));
    };

    recognition.onnomatch = () => {
      setTranscriptStatus("暂时没有识别出清晰文字；录音仍在保存，可以继续说慢一点。");
    };

    recognition.onend = () => {
      webRecognitionRef.current = null;
    };

    webRecognitionRef.current = recognition;
    try {
      recognition.start();
      return true;
    } catch {
      setTranscriptStatus("实时转写启动失败；录音仍会保存。");
      return false;
    }
  }

  function getSpeechRecognitionErrorMessage(error) {
    if (error === "not-allowed" || error === "service-not-allowed") {
      return "实时转写权限被拒绝；录音仍会保存。请允许麦克风和语音识别权限后重试。";
    }
    if (error === "audio-capture") {
      return "实时转写拿不到麦克风音频；录音仍会保存。请检查系统输入设备。";
    }
    if (error === "network") {
      return "实时转写服务网络不可用；录音仍会保存。当前浏览器环境可能无法连接语音识别服务。";
    }
    if (error === "no-speech") {
      return "没有识别到清晰语音；录音仍在保存。请靠近麦克风、放慢语速后继续。";
    }
    if (error === "language-not-supported") {
      return "当前浏览器不支持中文实时转写；录音仍会保存。";
    }
    return "实时转写中断；录音仍会保存。";
  }

  function getRecordingErrorMessage(error) {
    const name = error?.name || "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return "麦克风权限被拒绝。请点击浏览器地址栏左侧的权限图标，允许麦克风后再试。";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "没有检测到可用麦克风，请检查系统输入设备。";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "麦克风可能被其他应用占用，请关闭会议软件或录音软件后重试。";
    }
    return "录音启动失败，请确认浏览器允许麦克风，并检查系统麦克风权限。";
  }

  function clearRecording() {
    if (Platform.OS === "web" && audioUri) {
      URL.revokeObjectURL(audioUri);
    }
    setAudioUri(null);
    setAnswer("");
    setTranscriptionLoading(false);
    setTranscriptStatus("");
    setLiveTranscript("");
    setRecordingStarting(false);
  }

  async function restartRecording() {
    clearRecording();
    await toggleRecording();
  }

  function nextQuestion() {
    setOverrideQuestionId(null);
    setCurrentIndex((index) => (index + 1) % dailyQuestions.length);
    setAnswer("");
    setLatestRecord(null);
    setAudioUri(null);
    setTranscriptStatus("");
    setLiveTranscript("");
    setRecordingStarting(false);
    setTranscriptionLoading(false);
  }

  function practiceQuestion(questionId) {
    const index = dailyQuestions.findIndex((question) => question.id === questionId);
    if (index >= 0) {
      setCurrentIndex(index);
      setOverrideQuestionId(null);
    } else {
      setOverrideQuestionId(questionId);
    }
    setAnswer("");
    setLatestRecord(null);
    setAudioUri(null);
    setTranscriptStatus("");
    setLiveTranscript("");
    setRecordingStarting(false);
    setTranscriptionLoading(false);
    setActiveTab("today");
  }

  function importQuestions() {
    const imported = parseImportedQuestions(importDraft, allQuestions);
    if (!importDraft.trim()) {
      Alert.alert("没有可导入内容", "请先粘贴题目内容。每行一道题即可。");
      return;
    }
    if (!imported.length) {
      Alert.alert("没有新增题目", "这些题目可能已经在题库里，或内容太短。");
      return;
    }

    setCustomQuestions((items) => [...items, ...imported]);
    setImportDraft("");
    setShowImportPanel(false);
    setFilter("自定义");
    Alert.alert("导入成功", `已导入 ${imported.length} 道题，并自动补全分类、难度、标签和答题框架。`);
  }

  function saveAnswer() {
    const record = latestRecord || records[0];
    if (!record) {
      Alert.alert("暂无反馈", "请先完成一道题并生成反馈。");
      return;
    }
    setAnswers((items) => [
      {
        id: `${Date.now()}`,
        recordId: record.id,
        questionId: record.questionId,
        questionTitle: record.questionTitle,
        category: record.category,
        original: record.answer,
        optimized: record.feedback.optimized,
        status: "已收藏",
        createdAt: new Date().toISOString()
      },
      ...items
    ]);
    Alert.alert("已保存", "优化答案已加入个人答案库。");
  }

  function toggleFavorite(questionId) {
    setFavorites((items) => (
      items.includes(questionId)
        ? items.filter((id) => id !== questionId)
        : [...items, questionId]
    ));
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ExpoStatusBar style="dark" />
      <StatusBar barStyle="dark-content" />
      <LinearGradient colors={colors.appGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.app}>
        {activeTab !== "today" ? (
          <AppHeader
            activeTab={activeTab}
            showImportPanel={showImportPanel}
            onToggleImport={() => setShowImportPanel((value) => !value)}
          />
        ) : null}
        <ScrollView ref={mainScrollRef} contentContainerStyle={contentStyle} showsVerticalScrollIndicator={false}>
          <Animated.View style={[tabMotionStyle, activeTab === "today" && styles.trainingMotion]}>
            {activeTab === "today" && (
              <TodayScreen
                answer={answer}
                audioLevel={audioLevel}
                audioUri={audioUri}
                currentQuestion={currentQuestion}
                dailyQuestions={dailyQuestions}
                isRecording={isRecording}
                recordingStarting={recordingStarting}
                transcriptionLoading={transcriptionLoading}
                latestRecord={latestRecord}
                feedbackLoading={feedbackLoading}
                heroTopOffset={trainingHeroTop}
                records={records}
                nextQuestion={nextQuestion}
                onChangeAnswer={setAnswer}
                onRecord={toggleRecording}
                onRerecord={restartRecording}
                onSaveAnswer={saveAnswer}
                onSubmit={submitAnswer}
              />
            )}
            {activeTab === "library" && (
              showImportPanel ? (
                <LibraryImportScreen
                  customQuestionCount={customQuestions.length}
                  importDraft={importDraft}
                  onChangeImportDraft={setImportDraft}
                  onImportQuestions={importQuestions}
                />
              ) : (
                <LibraryScreen
                  allQuestions={allQuestions}
                  filter={filter}
                  favorites={favorites}
                  filteredQuestions={filteredQuestions}
                  onFavorite={toggleFavorite}
                  onFilter={setFilter}
                  onPractice={practiceQuestion}
                  records={records}
                />
              )
            )}
            {activeTab === "profile" && (
              <ProfileScreen
                answers={answers}
                records={records}
                setAnswers={setAnswers}
                stats={stats}
              />
            )}
          </Animated.View>
        </ScrollView>
        {!(activeTab === "library" && showImportPanel) ? <TabBar activeTab={activeTab} setActiveTab={setActiveTab} /> : null}
      </LinearGradient>
    </SafeAreaView>
  );
}

function AppHeader({ activeTab, showImportPanel, onToggleImport }) {
  const headerCopy = activeTab === "library"
    ? showImportPanel
      ? { title: "导入题库", subtitle: "批量添加自定义题目" }
      : { title: "题库", subtitle: "管理练习内容" }
    : { title: "我的", subtitle: "回顾训练与能力变化" };

  return (
    <View style={styles.header}>
      {activeTab === "library" && showImportPanel ? (
        <TouchableOpacity
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel="返回题库"
          style={styles.headerBackButton}
          onPress={onToggleImport}
        >
          <ArrowLeft size={21} color={colors.ink} strokeWidth={2.2} />
        </TouchableOpacity>
      ) : null}
      <View style={styles.headerCopy}>
        <Text style={styles.title}>{headerCopy.title}</Text>
        <Text style={styles.subtitle}>{headerCopy.subtitle}</Text>
      </View>
      {activeTab === "library" && !showImportPanel ? (
        <TouchableOpacity
          activeOpacity={0.78}
          accessibilityRole="button"
          accessibilityLabel={showImportPanel ? "收起导入题库" : "导入题库"}
          style={styles.headerAction}
          onPress={onToggleImport}
        >
          <Plus size={20} color={colors.accentDark} strokeWidth={2.4} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function TodayScreen(props) {
  const [showFeedbackDetails, setShowFeedbackDetails] = useState(false);
  const recordPulse = useRef(new Animated.Value(1)).current;
  const micAura = useRef(new Animated.Value(0)).current;
  const orbMotion = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setShowFeedbackDetails(false);
  }, [props.latestRecord?.id]);

  useEffect(() => {
    if (!props.isRecording) {
      recordPulse.stopAnimation();
      Animated.spring(recordPulse, {
        toValue: 1,
        friction: 7,
        tension: 90,
        useNativeDriver: true
      }).start();
      return undefined;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(recordPulse, {
          toValue: 1.045,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        }),
        Animated.timing(recordPulse, {
          toValue: 1,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [props.isRecording, recordPulse]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(micAura, {
          toValue: 1,
          duration: 2800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        }),
        Animated.timing(micAura, {
          toValue: 0,
          duration: 2800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [micAura]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(orbMotion, {
          toValue: 1,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        }),
        Animated.timing(orbMotion, {
          toValue: 0,
          duration: 2400,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [orbMotion]);

  const orbMotionStyle = {
    transform: [
      {
        translateY: orbMotion.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -7]
        })
      },
      {
        scale: orbMotion.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 1.045]
        })
      }
    ]
  };
  const recordingHaloStyle = {
    opacity: recordPulse.interpolate({
      inputRange: [1, 1.045],
      outputRange: [0.3, 0.06]
    }),
    transform: [
      {
        scale: recordPulse.interpolate({
          inputRange: [1, 1.045],
          outputRange: [1.04, 1.42]
        })
      }
    ]
  };
  const recordingMotionStyle = {
    transform: [
      {
        translateY: recordPulse.interpolate({
          inputRange: [1, 1.045],
          outputRange: [0, -2]
        })
      },
      { scale: recordPulse }
    ]
  };
  const micAuraStyle = {
    opacity: micAura.interpolate({
      inputRange: [0, 1],
      outputRange: props.isRecording ? [0.2, 0.34] : [0.08, 0.16]
    }),
    transform: [
      {
        scale: micAura.interpolate({
          inputRange: [0, 1],
          outputRange: props.isRecording ? [1.14, 1.38] : [1.08, 1.24]
        })
      }
    ]
  };

  return (
    <View style={[styles.screen, styles.trainingScreen, { paddingTop: props.heroTopOffset }]}>
      <View style={styles.immersiveHero}>
        <View style={styles.orbStage} pointerEvents="none">
          <Animated.View style={orbMotionStyle}>
            <View style={styles.focusOrb}>
              <LinearGradient colors={["rgba(141,122,247,0.44)", "rgba(93,76,207,0.18)", "rgba(240,237,255,0)"]} start={{ x: 0.2, y: 0.08 }} end={{ x: 0.88, y: 0.92 }} style={styles.focusOrbAura} />
              <LinearGradient colors={["rgba(255,255,255,0.74)", "rgba(222,216,255,0.48)", "rgba(141,122,247,0.14)"]} start={{ x: 0.72, y: 0.06 }} end={{ x: 0.18, y: 0.96 }} style={styles.focusOrbInner} />
              <LinearGradient colors={["rgba(93,76,207,0.26)", "rgba(141,122,247,0.08)", "rgba(255,255,255,0)"]} start={{ x: 0.04, y: 0.76 }} end={{ x: 0.86, y: 0.16 }} style={styles.focusOrbMist} />
              <View style={styles.focusOrbSweep} />
            </View>
          </Animated.View>
        </View>

        <View style={styles.immersivePrompt}>
          <View style={styles.promptTopRow}>
            <View style={styles.promptKickerGroup}>
              <Text style={styles.immersiveKicker}>今日训练</Text>
              <View style={styles.frameworkBadge}>
                <Text style={styles.frameworkBadgeText}>{props.currentQuestion.framework}</Text>
              </View>
            </View>
            <TouchableOpacity activeOpacity={0.78} style={styles.promptSwitchButton} onPress={props.nextQuestion}>
              <RotateCw size={14} color={colors.muted} strokeWidth={2.2} />
              <Text style={styles.promptSwitchText}>换题</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.immersiveTitle}>{props.currentQuestion.title}</Text>
          <View style={styles.frameworkGuide}>
            <View style={styles.frameworkGuideLine} />
            <Text style={styles.frameworkHint}>{props.currentQuestion.guide}</Text>
          </View>
          <View style={styles.tagRow}>
            <Tag text={props.currentQuestion.category} />
            <Tag text={props.currentQuestion.difficulty} tone="neutral" />
            {props.currentQuestion.tags.slice(0, 2).map((tag) => <Tag key={tag} text={tag} tone="blue" />)}
          </View>
        </View>
      </View>

      <View style={styles.trainingActionArea}>
        {!props.audioUri ? <View style={styles.voiceControlStage}>
          <Animated.View style={[styles.voicePrimaryWrap, recordingMotionStyle]}>
            <Animated.View pointerEvents="none" style={[styles.voiceAmbientHalo, micAuraStyle]}>
              <LinearGradient
                colors={["rgba(141,122,247,0.46)", "rgba(93,76,207,0.16)", "rgba(222,216,255,0)"]}
                start={{ x: 0.18, y: 0.12 }}
                end={{ x: 0.88, y: 0.9 }}
                style={styles.voiceAmbientGradient}
              />
            </Animated.View>
            {props.isRecording ? (
              <Animated.View pointerEvents="none" style={[styles.voiceRecordingHalo, recordingHaloStyle]}>
                <LinearGradient
                  colors={["rgba(141,122,247,0.48)", "rgba(222,216,255,0.28)", "rgba(240,237,255,0)"]}
                  start={{ x: 0.18, y: 0.08 }}
                  end={{ x: 0.88, y: 0.94 }}
                  style={styles.voiceRecordingHaloAura}
                />
                <LinearGradient
                  colors={["rgba(255,255,255,0.44)", "rgba(141,122,247,0.12)", "rgba(255,255,255,0)"]}
                  start={{ x: 0.72, y: 0.04 }}
                  end={{ x: 0.14, y: 0.92 }}
                  style={styles.voiceRecordingHaloMist}
                />
              </Animated.View>
            ) : null}
            <TouchableOpacity
              activeOpacity={0.84}
              disabled={props.recordingStarting}
              style={[styles.voicePrimaryButton, props.isRecording && styles.recordingButton, props.recordingStarting && styles.recordButtonPending]}
              onPress={props.onRecord}
            >
              <LinearGradient
                pointerEvents="none"
                colors={props.isRecording ? [colors.accentDark, colors.accent, "#aa9cff"] : ["#9d8cff", colors.accent, "#7360e7"]}
                start={{ x: 0.14, y: 0.08 }}
                end={{ x: 0.88, y: 0.92 }}
                style={styles.voiceButtonGradient}
              />
              <View style={styles.voiceButtonContent}>
                <VolumeWaveform level={props.isRecording ? props.audioLevel : 0.34} />
              </View>
            </TouchableOpacity>
          </Animated.View>
        </View> : null}
        {props.audioUri ? (
          <View style={[styles.answerComposer, styles.resultComposer]}>
            <AudioReview audioUri={props.audioUri} />
            <View style={styles.resultDivider} />
            <View style={styles.resultTranscriptSection}>
              <View style={styles.transcriptEditorHead}>
                <Text style={styles.inputLabel}>转写结果</Text>
                <Text style={styles.inputHint}>{props.transcriptionLoading ? "识别中" : "可编辑"}</Text>
              </View>
              {props.transcriptionLoading ? (
                <View style={styles.transcriptLoadingBox}>
                  <View style={styles.skeletonLineWide} />
                  <View style={styles.skeletonLine} />
                  <View style={styles.skeletonLineShort} />
                </View>
              ) : (
                <TextInput
                  multiline
                  value={props.answer}
                  onChangeText={props.onChangeAnswer}
                  placeholder="转写结果会显示在这里，也可以手动补充或修改。"
                  placeholderTextColor={colors.softText}
                  style={styles.transcriptEditorInput}
                  textAlignVertical="top"
                />
              )}
            </View>
            <View style={styles.resultActions}>
              <TouchableOpacity
                disabled={props.transcriptionLoading}
                style={[styles.secondaryButton, props.transcriptionLoading && styles.disabledButton]}
                onPress={props.onRerecord}
              >
                <RotateCw size={16} color={colors.ink} strokeWidth={2.2} />
                <Text style={styles.secondaryButtonText}>再录一次</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={props.feedbackLoading || props.transcriptionLoading}
                style={[
                  styles.primaryButton,
                  (props.feedbackLoading || props.transcriptionLoading) && styles.disabledButton
                ]}
                onPress={props.onSubmit}
              >
                <Text style={styles.primaryButtonText}>
                  {props.transcriptionLoading ? "转写中..." : props.feedbackLoading ? "生成中..." : "提交回答"}
                </Text>
                <CheckCircle2 size={17} color={colors.onAccent} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>

      {props.feedbackLoading && <FeedbackLoadingCard />}

      {props.latestRecord && (
        <View style={styles.practiceCompleteCard}>
          <View style={styles.practiceCompleteHead}>
            <View style={styles.practiceCompleteIcon}>
              <CheckCircle2 size={20} color={colors.success} strokeWidth={2.4} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.cardTitle}>已完成一次表达练习</Text>
              <Text style={styles.muted}>可以直接再来一题，也可以先看看这次反馈。</Text>
            </View>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.secondaryButton} onPress={props.nextQuestion}>
              <RotateCw size={16} color={colors.ink} strokeWidth={2.2} />
              <Text style={styles.secondaryButtonText}>再练一题</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryButton} onPress={() => setShowFeedbackDetails((value) => !value)}>
              <Sparkles size={16} color={colors.onAccent} strokeWidth={2.2} />
              <Text style={styles.primaryButtonText}>{showFeedbackDetails ? "收起反馈" : "查看反馈"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {props.latestRecord && showFeedbackDetails && (
        <FeedbackCard record={props.latestRecord} onSaveAnswer={props.onSaveAnswer} />
      )}
    </View>
  );
}

function VolumeWaveform({ level }) {
  const pattern = [0.46, 0.72, 1, 0.78, 0.58, 0.84, 0.48];
  const activeLevel = Math.max(0.08, Math.min(1, level || 0));

  return (
    <View style={styles.volumeWaveform} pointerEvents="none">
      {pattern.map((weight, index) => {
        const centerBias = 1 - Math.abs(index - 3) * 0.08;
        const height = 7 + activeLevel * weight * centerBias * 27;
        return <View key={index} style={[styles.volumeWaveBar, { height }]} />;
      })}
    </View>
  );
}

function AudioReview({ audioUri }) {
  const player = useAudioPlayer(audioUri, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [trackWidth, setTrackWidth] = useState(0);
  const duration = Number.isFinite(status.duration) ? status.duration : 0;
  const currentTime = Number.isFinite(status.currentTime) ? status.currentTime : 0;
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  async function togglePlayback() {
    if (status.playing) {
      player.pause();
      return;
    }
    if (duration > 0 && currentTime >= duration - 0.1) {
      await player.seekTo(0);
    }
    player.play();
  }

  function seekFromPress(event) {
    if (!trackWidth || !duration) return;
    const locationX = event.nativeEvent.locationX ?? 0;
    player.seekTo(Math.max(0, Math.min(duration, (locationX / trackWidth) * duration)));
  }

  return (
    <View style={styles.audioReviewSection}>
      <View style={styles.audioReviewHeader}>
        <View>
          <Text style={styles.audioReviewTitle}>录音回听</Text>
        </View>
      </View>
      <View style={styles.audioControls}>
        <TouchableOpacity
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={status.playing ? "暂停录音" : "播放录音"}
          disabled={!status.isLoaded}
          style={[styles.audioPlayButton, !status.isLoaded && styles.disabledButton]}
          onPress={togglePlayback}
        >
          {status.playing
            ? <Pause size={20} color={colors.onAccent} fill={colors.onAccent} strokeWidth={2} />
            : <Play size={20} color={colors.onAccent} fill={colors.onAccent} strokeWidth={2} />}
        </TouchableOpacity>
        <View style={styles.audioTimeline}>
          <TouchableOpacity
            activeOpacity={1}
            accessibilityRole="adjustable"
            accessibilityLabel="录音播放进度"
            style={styles.audioProgressHitArea}
            onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
            onPress={seekFromPress}
          >
            <View style={styles.audioProgressTrack}>
              <LinearGradient
                pointerEvents="none"
                colors={[colors.accentDark, colors.accent]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[styles.audioProgressFill, { width: `${progress * 100}%` }]}
              />
            </View>
          </TouchableOpacity>
          <View style={styles.audioTimeRow}>
            <Text style={styles.audioTime}>{formatAudioTime(currentTime)}</Text>
            <Text style={styles.audioTime}>{formatAudioTime(duration)}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

function formatAudioTime(seconds) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  const minutes = Math.floor(safeSeconds / 60);
  return `${minutes}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

function LibraryScreen({
  allQuestions,
  filter,
  filteredQuestions,
  favorites,
  onFavorite,
  onFilter,
  onPractice,
  records
}) {
  const filters = ["全部", "收藏", "自定义", ...new Set(allQuestions.flatMap((question) => [question.category, question.difficulty]))];

  return (
    <View style={styles.screen}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {filters.map((item) => (
          <TouchableOpacity key={item} activeOpacity={0.82} style={[styles.filterChip, filter === item && styles.filterChipActive]} onPress={() => onFilter(item)}>
            <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>{item}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <SectionTitle title="题目列表" meta={`${filteredQuestions.length} 题`} />
      {filteredQuestions.length === 0 ? <Empty text="当前筛选下暂无题目，可以切回全部或导入自己的题库。" /> : null}
      <View style={styles.questionList}>
        {filteredQuestions.map((question) => (
          <QuestionCard
            key={question.id}
            completed={records.some((record) => record.questionId === question.id)}
            favorite={favorites.includes(question.id)}
            question={question}
            onFavorite={onFavorite}
            onPractice={onPractice}
          />
        ))}
      </View>
    </View>
  );
}

function LibraryImportScreen({ customQuestionCount, importDraft, onChangeImportDraft, onImportQuestions }) {
  return (
    <View style={[styles.screen, styles.importScreen]}>
      <View style={styles.importPageIntro}>
        <Text style={styles.pageKicker}>批量导入</Text>
        <Text style={styles.pageTitle}>粘贴你的面试题</Text>
        <Text style={styles.pageText}>每行一道题，系统会自动补全分类、难度、标签和练习框架。</Text>
      </View>
      <View style={styles.importCard}>
        <View style={styles.importHead}>
          <View style={styles.importCopy}>
            <Text style={styles.cardTitle}>题目内容</Text>
            <Text style={styles.muted}>支持一次粘贴多道题，空白行会被自动忽略。</Text>
          </View>
          <Tag text={`${customQuestionCount} 自定义`} tone="neutral" />
        </View>
        <TextInput
          multiline
          value={importDraft}
          onChangeText={onChangeImportDraft}
          placeholder={"例如：\n请介绍一个你主导过的 AI 产品项目\n如果用户留存下降，你会如何分析"}
          placeholderTextColor={colors.softText}
          style={[styles.importInput, styles.importPageInput]}
          textAlignVertical="top"
          autoFocus={Platform.OS === "web"}
        />
        <TouchableOpacity style={styles.primaryButtonFull} onPress={onImportQuestions}>
          <Text style={styles.primaryButtonText}>导入题库</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function RecordsScreen({ records }) {
  return (
    <View style={styles.screen}>
      <SectionTitle title="训练记录" meta={`${records.length} 条`} />
      {records.length === 0 ? <Empty text="完成一题后，这里会记录你的回答、评分和优化建议。" /> : null}
      {records.map((record) => (
        <View key={record.id} style={styles.card}>
          <Text style={styles.cardTitle}>{record.questionTitle}</Text>
          <View style={styles.tagRow}>
            <Tag text={`${getFeedbackTotal(record.feedback)} 分`} />
            <Tag text={record.mode} tone="neutral" />
            <Tag text={formatDate(record.createdAt)} tone="blue" />
          </View>
          <Text style={styles.muted}>{record.feedback.diagnosis}</Text>
        </View>
      ))}
    </View>
  );
}

function ProfileScreen({ answers, records, setAnswers, stats }) {
  return (
    <View style={styles.screen}>
      <View style={styles.assetGrid}>
        <Metric label="总训练" value={`${records.length}`} />
        <Metric label="平均分" value={stats.average || "--"} />
        <Metric label="连续天数" value={`${stats.streak}`} />
        <Metric label="答案库" value={`${answers.length}`} />
      </View>

      <WeeklyTrainingChart records={records} />
      <ReportScreen records={records} stats={stats} compact />
      <AnswersScreen answers={answers} setAnswers={setAnswers} compact />
      <RecordsScreen records={records} compact />
    </View>
  );
}

function WeeklyTrainingChart({ records }) {
  const summary = useMemo(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const mondayOffset = (today.getDay() + 6) % 7;
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - mondayOffset);
    const labels = ["一", "二", "三", "四", "五", "六", "日"];
    const dateKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    const counts = new Map();

    records.forEach((record) => {
      const date = new Date(record.createdAt);
      if (!Number.isNaN(date.getTime())) {
        const localDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        counts.set(dateKey(localDate), (counts.get(dateKey(localDate)) || 0) + 1);
      }
    });

    const days = labels.map((label, index) => {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + index);
      return {
        count: counts.get(dateKey(date)) || 0,
        date,
        isToday: dateKey(date) === dateKey(today),
        label
      };
    });
    const weekEnd = days[6].date;

    return {
      days,
      range: `${weekStart.getMonth() + 1}.${weekStart.getDate()} - ${weekEnd.getMonth() + 1}.${weekEnd.getDate()}`,
      total: days.reduce((sum, day) => sum + day.count, 0)
    };
  }, [records]);
  const maxCount = Math.max(1, ...summary.days.map((day) => day.count));

  return (
    <View style={styles.weeklyCard}>
      <View style={styles.weeklyHeader}>
        <View style={styles.weeklyTitleGroup}>
          <View style={styles.weeklyIcon}>
            <ChartColumn size={17} color={colors.onAccent} strokeWidth={2.2} />
          </View>
          <View>
            <Text style={[styles.cardTitle, styles.weeklyTitle]}>每周学习情况</Text>
            <Text style={styles.weeklyRange}>{summary.range}</Text>
          </View>
        </View>
        <View style={styles.weeklyTotalBadge}>
          <Text style={styles.weeklyTotalValue}>{summary.total}</Text>
          <Text style={styles.weeklyTotalLabel}>次训练</Text>
        </View>
      </View>

      <View style={styles.weeklyChartArea}>
        <View pointerEvents="none" style={styles.weeklyGrid}>
          <View style={styles.weeklyGridLine} />
          <View style={styles.weeklyGridLine} />
          <View style={styles.weeklyGridLine} />
        </View>
        <View style={styles.weeklyBars}>
          {summary.days.map((day) => {
            const barHeight = day.count ? Math.max(18, (day.count / maxCount) * 96) : 7;
            return (
              <View key={day.label} style={styles.weeklyDay}>
                <View style={styles.weeklyBarStage}>
                  {day.count ? <Text style={[styles.weeklyCount, day.isToday && styles.weeklyCountToday]}>{day.count}</Text> : null}
                  {day.isToday ? (
                    <LinearGradient
                      colors={[colors.accentDark, colors.accent, "#aa9cff"]}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 1 }}
                      style={[styles.weeklyBar, { height: barHeight }]}
                    />
                  ) : (
                    <View style={[styles.weeklyBar, styles.weeklyBarMuted, { height: barHeight }]} />
                  )}
                </View>
                <View style={[styles.weeklyDayLabel, day.isToday && styles.weeklyDayLabelToday]}>
                  <Text style={[styles.weeklyDayText, day.isToday && styles.weeklyDayTextToday]}>{day.label}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

function AnswersScreen({ answers, setAnswers }) {
  function toggleFocus(answerId) {
    setAnswers((items) => items.map((item) => (
      item.id === answerId
        ? { ...item, status: item.status === "面试前复习" ? "已收藏" : "面试前复习" }
        : item
    )));
  }

  return (
    <View style={styles.screen}>
      <SectionTitle title="个人答案库" meta={`${answers.length} 条`} />
      {answers.length === 0 ? <Empty text="保存反馈里的优化答案后，这里会形成你的面试前速记库。" /> : null}
      {answers.map((answer) => (
        <View key={answer.id} style={styles.card}>
          <Text style={styles.cardTitle}>{answer.questionTitle}</Text>
          <View style={styles.tagRow}>
            <Tag text={answer.category} />
            <Tag text={answer.status} tone="blue" />
          </View>
          <Text style={styles.muted}>{answer.optimized}</Text>
          <TouchableOpacity style={styles.secondaryButtonFull} onPress={() => toggleFocus(answer.id)}>
            <Text style={styles.secondaryButtonText}>{answer.status === "面试前复习" ? "取消重点" : "标为重点复习"}</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}

function ReportScreen({ records, stats }) {
  return (
    <View style={styles.screen}>
      <SectionTitle title="能力报告" meta={records.length ? "已生成" : "待训练"} />
      <View style={styles.reportPanel}>
        {scoreLabels.map(([key, label]) => (
          <ScoreRow key={key} label={label} value={stats.scores[key]} />
        ))}
      </View>
      <View style={styles.nextStepCard}>
        <Text style={styles.cardTitle}>推荐下一步</Text>
        <Text style={styles.muted}>
          {records.length
            ? `下一轮优先训练“${stats.weakness}”。提交前检查第一句话是否给结论，并至少补充一个结果指标。`
            : "先完成一次训练，系统会根据你的得分生成建议。"}
        </Text>
      </View>
    </View>
  );
}

function FeedbackCard({ record, onSaveAnswer }) {
  const total = getFeedbackTotal(record.feedback);
  const isAiFeedback = record.feedbackSource === "DeepSeek" || ["deepseek", "openai"].includes(record.feedback.source);

  return (
    <View style={styles.feedbackCard}>
      <View style={styles.scoreHead}>
        <View style={styles.scoreBadge}>
          <Text style={styles.bigScore}>{total}</Text>
          <Text style={styles.scoreUnit}>分</Text>
        </View>
        <View style={styles.flex}>
          <Text style={styles.reportTitle}>本次反馈</Text>
          <Text style={styles.muted}>{record.feedback.diagnosis}</Text>
          <Text style={styles.sourceText}>{record.feedbackSource || "本地评分"}</Text>
        </View>
      </View>
      <View style={styles.tagRow}>
        <Tag text={isAiFeedback ? "AI 接口反馈" : "本地兜底反馈"} tone={isAiFeedback ? "blue" : "neutral"} />
        {record.feedback.model ? <Tag text={record.feedback.model} tone="neutral" /> : null}
      </View>
      <View style={styles.reportPanel}>
        {scoreLabels.map(([key, label]) => (
          <ScoreRow key={key} label={label} value={record.feedback.scores[key]} />
        ))}
      </View>
      <FeedbackSection title="主要问题" items={record.feedback.issues} />
      <FeedbackSection title="优化建议" items={record.feedback.suggestions} />
      <View style={styles.answerBlock}>
        <Text style={styles.cardTitle}>优化后的参考答案</Text>
        <Text style={styles.muted}>{record.feedback.optimized}</Text>
      </View>
      <TouchableOpacity style={styles.primaryButtonFull} onPress={onSaveAnswer}>
        <Text style={styles.primaryButtonText}>保存到答案库</Text>
      </TouchableOpacity>
    </View>
  );
}

function FeedbackLoadingCard() {
  return (
    <View style={styles.feedbackCard}>
      <View style={styles.loadingHead}>
        <Text style={styles.cardTitle}>正在生成 AI 反馈</Text>
        <Text style={styles.muted}>正在检查结论、结构、逻辑和量化支撑。</Text>
      </View>
      <View style={styles.skeletonStack}>
        <View style={styles.skeletonLineWide} />
        <View style={styles.skeletonLine} />
        <View style={styles.skeletonLineShort} />
      </View>
    </View>
  );
}

function QuestionCard({ question, completed, favorite, onFavorite, onPractice }) {
  return (
    <View style={[styles.card, styles.libraryQuestionCard, completed && styles.cardCompleted]}>
      <View style={styles.questionCardTop}>
        <Text style={styles.cardTitle}>{question.title}</Text>
      </View>
      <View style={styles.questionCardFooter}>
        <View style={styles.questionTagRow}>
          <Tag text={completed ? "已练" : "未练"} tone="neutral" />
          <Tag text={question.category} />
          <Tag text={question.difficulty} tone="neutral" />
          {question.source === "custom" ? <Tag text="自定义" tone="neutral" /> : null}
        </View>
        <View style={styles.questionCardActionGroup}>
          <FavoriteButton favorite={favorite} onPress={() => onFavorite(question.id)} />
          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel="开始训练"
            style={styles.questionPracticeButton}
            onPress={() => onPractice(question.id)}
          >
            <Sparkles size={16} color={colors.onAccent} strokeWidth={2.2} />
            <Text style={styles.questionPracticeText}>训练</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function FavoriteButton({ favorite, onPress }) {
  const motion = useRef(new Animated.Value(0)).current;
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }

    motion.setValue(0);
    Animated.sequence([
      Animated.timing(motion, {
        toValue: 1,
        duration: 130,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }),
      Animated.spring(motion, {
        toValue: 0,
        friction: 5,
        tension: 150,
        useNativeDriver: true
      })
    ]).start();
  }, [favorite, motion]);

  return (
    <Animated.View
      style={[
        styles.favoriteButtonWrap,
        {
          transform: [
            { scale: motion.interpolate({ inputRange: [0, 1], outputRange: [1, favorite ? 1.14 : 0.9] }) },
            { translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [0, favorite ? -2 : 1] }) }
          ]
        }
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.78}
        accessibilityRole="button"
        accessibilityLabel={favorite ? "取消收藏" : "收藏题目"}
        style={[styles.favoriteIconButton, favorite && styles.favoriteIconButtonActive]}
        onPress={onPress}
      >
        <Heart size={19} color={favorite ? colors.accentDark : colors.muted} fill={favorite ? colors.accent : "transparent"} strokeWidth={2.1} />
      </TouchableOpacity>
    </Animated.View>
  );
}

function FeedbackSection({ title, items }) {
  return (
    <View style={styles.feedbackSection}>
      <Text style={styles.cardTitle}>{title}</Text>
      {items.map((item) => (
        <View key={item} style={styles.listRow}>
          <View style={styles.listMarker} />
          <Text style={styles.listItem}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function ScoreRow({ label, value }) {
  const score = Number(value) || 0;
  return (
    <View style={styles.scoreLine}>
      <Text style={styles.scoreLabel}>{label}</Text>
      <View style={styles.scoreTrack}>
        <View style={[styles.scoreFill, { width: `${Math.min(100, score)}%` }]} />
      </View>
      <Text style={styles.scoreValue}>{value || "--"}</Text>
    </View>
  );
}

function TabBar({ activeTab, setActiveTab }) {
  return (
    <View style={styles.tabBarDock}>
      <View style={styles.tabBar}>
        {tabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected: activeTab === tab.key }}
            activeOpacity={0.78}
            style={[styles.tabItem, activeTab === tab.key && styles.tabItemActive]}
            onPress={() => setActiveTab(tab.key)}
          >
            <TabGlyph name={tab.icon} active={activeTab === tab.key} />
            <Text style={[styles.tabLabel, activeTab === tab.key && styles.tabLabelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function TabGlyph({ name, active }) {
  const iconProps = {
    size: 20,
    color: active ? colors.accentDark : colors.muted,
    strokeWidth: active ? 2.4 : 2
  };
  const Icon = name === "library" ? Library : name === "profile" ? UserRound : BookOpen;

  return (
    <View style={[styles.tabIconShell, active && styles.tabIconShellActive]}>
      <Icon {...iconProps} />
    </View>
  );
}

function Metric({ label, value }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function SectionTitle({ title, meta }) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.sectionHeading}>{title}</Text>
      <Text style={styles.sectionMeta}>{meta}</Text>
    </View>
  );
}

function Tag({ text, tone = "accent" }) {
  return (
    <View style={[styles.tag, styles[`tag_${tone}`]]}>
      <Text style={[styles.tagText, styles[`tagText_${tone}`]]}>{text}</Text>
    </View>
  );
}

function Empty({ text }) {
  return <Text style={styles.empty}>{text}</Text>;
}

function parseImportedQuestions(text, existingQuestions) {
  const existingTitles = new Set(existingQuestions.map((question) => normalizeTitle(question.title)));
  const seenTitles = new Set();
  return text
    .split(/\r?\n/)
    .map(cleanImportedLine)
    .filter((line) => line.length >= 6)
    .filter((title) => {
      const key = normalizeTitle(title);
      if (!key || existingTitles.has(key) || seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    })
    .map((title, index) => buildImportedQuestion(title, index));
}

function cleanImportedLine(line) {
  return line
    .replace(/^\s*(?:[-*·]|\d+[.)、]|[一二三四五六七八九十]+[、.])\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitle(value) {
  return String(value || "").replace(/\s+/g, "").toLowerCase();
}

function buildImportedQuestion(title, index) {
  const category = inferQuestionCategory(title);
  const difficulty = inferQuestionDifficulty(title);
  const tags = inferQuestionTags(title, category);
  const framework = inferQuestionFramework(category, title);

  return {
    id: `custom-${Date.now()}-${index}`,
    title,
    category,
    difficulty,
    tags,
    framework,
    guide: makeQuestionGuide(framework, category),
    source: "custom"
  };
}

function inferQuestionCategory(title) {
  if (/自我介绍|介绍自己|优势|劣势|为什么.*你|适合/.test(title)) return "自我介绍";
  if (/项目|经历|主导|参与|落地|复盘/.test(title)) return "项目经历";
  if (/Agent|AI|模型|大模型|算法|智能|自动化|prompt/i.test(title)) return "AI 产品理解";
  if (/设计|方案|MVP|功能|需求|原型|体验/.test(title)) return "产品设计";
  if (/数据|指标|留存|转化|漏斗|增长|下降|分析/.test(title)) return "数据分析";
  if (/用户|调研|访谈|问卷|样本|画像/.test(title)) return "用户研究";
  if (/商业|定价|付费|收入|成本|变现|商业化/.test(title)) return "商业化";
  if (/协作|冲突|团队|推动|沟通|跨部门/.test(title)) return "行为面试";
  if (/质疑|压力|失败|挑战|反驳|不足/.test(title)) return "压力追问";
  return "通用面试";
}

function inferQuestionDifficulty(title) {
  if (/质疑|压力|失败|挑战|反驳|下降|冲突|商业化|定价/.test(title)) return "高压";
  if (/项目|设计|分析|判断|策略|方案|主导|推动/.test(title)) return "中等";
  return "基础";
}

function inferQuestionTags(title, category) {
  const tags = ["结构"];
  if (/AI|Agent|模型|大模型|算法|prompt|智能/i.test(title) || category === "AI 产品理解") tags.push("AI 理解");
  if (/数据|指标|留存|转化|增长|效率|成本|收入|量化|%|\d/.test(title)) tags.push("量化");
  if (/产品|用户|需求|体验|功能|方案|商业|价值/.test(title)) tags.push("产品感");
  if (/岗位|优势|适合|团队|协作|面试/.test(title)) tags.push("岗位匹配");
  if (/表达|介绍|总结|复盘|沟通/.test(title)) tags.push("表达精炼");
  return [...new Set(tags)].slice(0, 3);
}

function inferQuestionFramework(category, title) {
  if (category === "自我介绍") return "PREP";
  if (category === "项目经历" || category === "行为面试") return "STAR";
  if (category === "AI 产品理解") return "SCQA";
  if (category === "产品设计") return "用户-场景-方案-指标";
  if (category === "数据分析") return "指标拆解";
  if (category === "用户研究") return "目标-样本-方法-产出";
  if (category === "商业化") return "价值-分层-价格-验证";
  if (category === "压力追问") return "承认-澄清-证明-反思";
  if (/为什么|如何判断/.test(title)) return "结论-原因-例证";
  return "结论-结构-例证-回扣";
}

function makeQuestionGuide(framework, category) {
  const guides = {
    PREP: "Point 结论先行 -> Reason 给出原因 -> Example 用项目或数据证明 -> Point 回扣岗位匹配。",
    STAR: "Situation 交代场景 -> Task 明确目标 -> Action 拆解行动 -> Result 用指标呈现结果。",
    SCQA: "Situation 说明背景 -> Complication 提出矛盾 -> Question 明确问题 -> Answer 给出判断。",
    "用户-场景-方案-指标": "先锁定目标用户和高频场景，再给出核心方案，最后说明验证指标。",
    "指标拆解": "先定义核心指标，再拆解漏斗、分层、行为路径和可能原因。",
    "目标-样本-方法-产出": "先说明调研目标，再定义样本、方法和最终产出。",
    "价值-分层-价格-验证": "先判断付费价值，再设计用户分层、价格边界和验证方式。",
    "承认-澄清-证明-反思": "先稳定回应，再澄清评价口径，用证据证明，并说明反思和改进。"
  };
  return guides[framework] || `围绕${category}，先给结论，再按原因、案例和结果组织回答。`;
}

function buildStats(records) {
  if (!records.length) {
    return {
      average: null,
      streak: 0,
      weakness: "待训练",
      scores: {}
    };
  }

  const scores = {};
  scoreLabels.forEach(([key]) => {
    scores[key] = Math.round(records.reduce((sum, record) => sum + record.feedback.scores[key], 0) / records.length);
  });
  const weakest = scoreLabels
    .map(([key, label]) => [label, scores[key]])
    .sort((a, b) => a[1] - b[1])[0][0];

  return {
    average: Math.round(records.reduce((sum, record) => sum + getFeedbackTotal(record.feedback), 0) / records.length),
    streak: calculateStreak(records),
    weakness: weakest,
    scores
  };
}

function getFeedbackTotal(feedback) {
  const total = Number(feedback?.total);
  if (Number.isFinite(total) && total > 0) return Math.round(total);

  const values = scoreLabels
    .map(([key]) => Number(feedback?.scores?.[key]))
    .filter((score) => Number.isFinite(score));
  if (!values.length) return 0;
  return Math.round(values.reduce((sum, score) => sum + score, 0) / values.length);
}

function calculateStreak(records) {
  const days = new Set(records.map((record) => new Date(record.createdAt).toDateString()));
  let streak = 0;
  const cursor = new Date();
  while (days.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function formatDate(value) {
  const date = new Date(value);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// Soft wellness app tokens inspired by calm editorial mobile UI.
const colors = {
  appGradient: ["#fff9ee", "#f4f0ff", "#eef1ff"],
  heroGradient: ["#fff8e8", "#f5efff", "#ffffff"],
  bg: "#f4f0ff",
  surface: "#fffaf1",
  card: "#fffefd",
  panel: "#f7f2fb",
  elevated: "#f3edff",
  ink: "#17151f",
  muted: "#696274",
  softText: "#968fa2",
  line: "#eee6f0",
  lineStrong: "#ddd3e4",
  accent: "#8d7af7",
  accentDark: "#5d4ccf",
  onAccent: "#ffffff",
  accentSoft: "#ded8ff",
  accentMist: "#f0edff",
  butter: "#ffd967",
  butterSoft: "#fff1b8",
  neutral: "#ebe5ef",
  success: "#6d987b",
  danger: "#ef6b73"
};

const softShadow = {
  shadowColor: "#9b87b3",
  shadowOffset: { width: 0, height: 18 },
  shadowOpacity: 0.16,
  shadowRadius: 32,
  elevation: 5
};

const paperShadow = {
  shadowColor: "#8d7af7",
  shadowOffset: { width: 0, height: 16 },
  shadowOpacity: 0.14,
  shadowRadius: 28,
  elevation: 4
};

const fonts = {
  display: Platform.select({
    ios: "System",
    android: "sans-serif",
    web: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    default: "sans-serif"
  })
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg
  },
  app: {
    flex: 1,
    backgroundColor: colors.bg
  },
  header: {
    width: "100%",
    maxWidth: 760,
    minHeight: 70,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 13,
    paddingBottom: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "transparent"
  },
  headerAction: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(240,237,255,0.78)",
    borderWidth: 1,
    borderColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 3
  },
  headerBackButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.62)",
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  logo: {
    width: 42,
    height: 42,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden"
  },
  logoImage: {
    width: 42,
    height: 42
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: "800",
    letterSpacing: 0
  },
  subtitle: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17
  },
  streakPill: {
    minWidth: 58,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    ...paperShadow
  },
  streakValue: {
    color: colors.accent,
    fontSize: 18,
    fontWeight: "900"
  },
  streakLabel: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "700"
  },
  content: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 124
  },
  secondaryContent: {
    paddingBottom: 32
  },
  trainingContent: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingTop: 18,
    paddingBottom: 112
  },
  trainingMotion: {
    flex: 1
  },
  screen: {
    gap: 16
  },
  trainingScreen: {
    flex: 1,
    justifyContent: "space-between",
    gap: 24,
    paddingBottom: 30
  },
  immersiveHero: {
    minHeight: 304,
    paddingHorizontal: 22,
    paddingTop: 2,
    justifyContent: "flex-start",
    gap: 30
  },
  orbStage: {
    height: 122,
    alignItems: "center",
    justifyContent: "center"
  },
  focusOrb: {
    width: 122,
    height: 122,
    borderRadius: 61,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(240,237,255,0.08)",
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.2,
    shadowRadius: 52,
    elevation: 4
  },
  focusOrbAura: {
    position: "absolute",
    inset: 0,
    borderRadius: 61,
    opacity: 0.9
  },
  focusOrbInner: {
    width: 94,
    height: 94,
    borderRadius: 47,
    opacity: 0.78
  },
  focusOrbMist: {
    position: "absolute",
    left: 13,
    bottom: 15,
    width: 96,
    height: 58,
    borderRadius: 60,
    opacity: 0.86,
    transform: [{ rotate: "-16deg" }]
  },
  focusOrbSweep: {
    position: "absolute",
    left: 19,
    bottom: 23,
    width: 84,
    height: 34,
    borderBottomLeftRadius: 95,
    borderBottomRightRadius: 95,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderBottomWidth: 3,
    borderBottomColor: "rgba(255,255,255,0.46)",
    transform: [{ rotate: "-18deg" }],
    opacity: 0.62
  },
  immersivePrompt: {
    gap: 11,
    paddingBottom: 4
  },
  promptTopRow: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  promptKickerGroup: {
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7
  },
  immersiveKicker: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "800"
  },
  frameworkBadge: {
    minHeight: 24,
    paddingHorizontal: 9,
    borderRadius: 999,
    backgroundColor: colors.accentMist,
    borderWidth: 1,
    borderColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center"
  },
  frameworkBadgeText: {
    color: colors.accentDark,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "900"
  },
  promptSwitchButton: {
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: "rgba(255,253,248,0.72)",
    borderWidth: 1,
    borderColor: colors.line
  },
  promptSwitchText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800"
  },
  immersiveTitle: {
    color: colors.ink,
    fontSize: 25,
    lineHeight: 33,
    fontWeight: "900",
    letterSpacing: 0
  },
  frameworkGuide: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 9,
    paddingVertical: 8,
    paddingRight: 10,
    borderRadius: 12,
    backgroundColor: "rgba(240,237,255,0.54)"
  },
  frameworkGuideLine: {
    width: 3,
    borderRadius: 999,
    backgroundColor: colors.accentSoft
  },
  frameworkHint: {
    flex: 1,
    minWidth: 0,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19
  },
  trainingActionArea: {
    gap: 12
  },
  voiceControlStage: {
    minHeight: 82,
    alignItems: "center",
    justifyContent: "center",
    gap: 7
  },
  immersiveMetaCard: {
    padding: 16,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.72)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.92)",
    gap: 13,
    ...paperShadow
  },
  immersiveMetaTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12
  },
  answerComposer: {
    padding: 12,
    borderRadius: 28,
    backgroundColor: "rgba(255,255,255,0.86)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.98)",
    gap: 8,
    ...softShadow
  },
  resultComposer: {
    padding: 14,
    borderRadius: 24,
    gap: 11
  },
  resultDivider: {
    height: 1,
    backgroundColor: colors.line
  },
  resultTranscriptSection: {
    gap: 8
  },
  resultActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  voicePrimaryWrap: {
    width: 78,
    height: 78,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center"
  },
  voiceAmbientHalo: {
    position: "absolute",
    width: 78,
    height: 78,
    borderRadius: 39,
    overflow: "hidden"
  },
  voiceAmbientGradient: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 39
  },
  voiceRecordingHalo: {
    position: "absolute",
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: "rgba(240,237,255,0.12)",
    overflow: "hidden"
  },
  voiceRecordingHaloAura: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 39
  },
  voiceRecordingHaloMist: {
    position: "absolute",
    left: 9,
    bottom: 10,
    width: 62,
    height: 38,
    borderRadius: 40,
    transform: [{ rotate: "-16deg" }]
  },
  voicePrimaryButton: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: colors.accent,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 22 },
    shadowOpacity: 0.28,
    shadowRadius: 34,
    elevation: 8
  },
  voiceButtonGradient: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 39
  },
  voiceButtonContent: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
    alignItems: "center",
    justifyContent: "center"
  },
  volumeWaveform: {
    width: 43,
    height: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3
  },
  volumeWaveBar: {
    width: 3.5,
    minHeight: 7,
    borderRadius: 999,
    backgroundColor: colors.onAccent,
    shadowColor: colors.onAccent,
    shadowOpacity: 0.3,
    shadowRadius: 4
  },
  transcriptEditorHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  transcriptEditorInput: {
    width: "100%",
    height: 100,
    minHeight: 100,
    padding: 14,
    borderRadius: 22,
    backgroundColor: "rgba(255,253,248,0.62)",
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 23
  },
  transcriptLoadingBox: {
    minHeight: 100,
    padding: 16,
    borderRadius: 22,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line,
    justifyContent: "center",
    gap: 12
  },
  trainingHeader: {
    minHeight: 244,
    padding: 20,
    borderRadius: 28,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    gap: 14,
    ...softShadow
  },
  trainingCopy: {
    gap: 6,
    paddingRight: 126
  },
  heroStack: {
    position: "absolute",
    right: 12,
    top: 54,
    width: 132,
    height: 136
  },
  heroPaper: {
    position: "absolute",
    width: 104,
    height: 118,
    borderRadius: 26,
    backgroundColor: "rgba(255,255,255,0.84)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.96)",
    alignItems: "center",
    justifyContent: "center",
    ...paperShadow
  },
  heroPaperBack: {
    right: 2,
    top: 8,
    backgroundColor: "#efeaff",
    transform: [{ rotate: "8deg" }]
  },
  heroPaperFront: {
    left: 0,
    top: 0,
    padding: 14,
    transform: [{ rotate: "-7deg" }]
  },
  heroPaperKicker: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "900"
  },
  heroPaperTitle: {
    marginTop: 8,
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 22,
    textAlign: "center",
    fontWeight: "700"
  },
  pageKicker: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
    textTransform: "uppercase"
  },
  pageTitle: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: "700",
    letterSpacing: 0
  },
  pageText: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 23,
    maxWidth: 560
  },
  todayCounter: {
    position: "absolute",
    right: 20,
    top: 18,
    minWidth: 64,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.76)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.92)",
    alignItems: "center",
    ...paperShadow
  },
  todayCounterValue: {
    color: colors.ink,
    fontSize: 22,
    lineHeight: 24,
    fontWeight: "900"
  },
  todayCounterLabel: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 11,
    fontWeight: "800"
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.72)",
    overflow: "hidden"
  },
  progressFill: {
    height: 8,
    borderRadius: 999,
    backgroundColor: colors.accent
  },
  segment: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.64)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.82)"
  },
  segmentButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center"
  },
  segmentButtonActive: {
    backgroundColor: colors.accent,
    ...paperShadow
  },
  segmentText: {
    color: colors.muted,
    fontWeight: "900"
  },
  segmentTextActive: {
    color: colors.onAccent
  },
  metricRow: {
    flexDirection: "row",
    gap: 12
  },
  metric: {
    flex: 1,
    minWidth: "47%",
    padding: 16,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    ...paperShadow
  },
  metricLabel: {
    color: colors.muted,
    fontSize: 13
  },
  metricValue: {
    marginTop: 8,
    color: colors.ink,
    fontSize: 25,
    fontWeight: "900"
  },
  assetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  weeklyCard: {
    padding: 17,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 16,
    ...paperShadow
  },
  weeklyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14
  },
  weeklyTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  weeklyIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    ...paperShadow
  },
  weeklyRange: {
    marginTop: 2,
    color: colors.softText,
    fontSize: 12,
    lineHeight: 16
  },
  weeklyTitle: {
    flex: 0
  },
  weeklyTotalBadge: {
    minWidth: 64,
    minHeight: 42,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: colors.accentMist,
    borderWidth: 1,
    borderColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center"
  },
  weeklyTotalValue: {
    color: colors.accentDark,
    fontSize: 16,
    lineHeight: 18,
    fontWeight: "900"
  },
  weeklyTotalLabel: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "700"
  },
  weeklyChartArea: {
    height: 160,
    position: "relative"
  },
  weeklyGrid: {
    position: "absolute",
    left: 6,
    right: 6,
    top: 12,
    bottom: 35,
    justifyContent: "space-between"
  },
  weeklyGridLine: {
    height: 1,
    backgroundColor: colors.line
  },
  weeklyBars: {
    height: "100%",
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between"
  },
  weeklyDay: {
    width: 34,
    height: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7
  },
  weeklyBarStage: {
    width: 30,
    height: 124,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4
  },
  weeklyBar: {
    width: 24,
    minHeight: 7,
    borderRadius: 8
  },
  weeklyBarMuted: {
    backgroundColor: "rgba(141,122,247,0.3)"
  },
  weeklyCount: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "800"
  },
  weeklyCountToday: {
    color: colors.accentDark
  },
  weeklyDayLabel: {
    width: 25,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center"
  },
  weeklyDayLabelToday: {
    backgroundColor: colors.accentDark
  },
  weeklyDayText: {
    color: colors.softText,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700"
  },
  weeklyDayTextToday: {
    color: colors.onAccent
  },
  card: {
    padding: 17,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
    ...paperShadow
  },
  cardCompleted: {
    borderColor: colors.accentSoft,
    backgroundColor: "#fbf9ff"
  },
  focusCard: {
    padding: 18,
    borderRadius: 28,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 14,
    ...softShadow
  },
  workbenchHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  workbenchTitleGroup: {
    flex: 1
  },
  sectionKicker: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.2
  },
  workbenchTitle: {
    marginTop: 4,
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700"
  },
  questionPaperStage: {
    minHeight: 246,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 2,
    marginBottom: 2
  },
  paperLayer: {
    position: "absolute",
    width: "86%",
    minHeight: 194,
    borderRadius: 30,
    backgroundColor: "#f5f0fb",
    borderWidth: 1,
    borderColor: colors.line
  },
  paperLayerOne: {
    bottom: 16,
    transform: [{ rotate: "-4deg" }],
    opacity: 0.86
  },
  paperLayerTwo: {
    bottom: 6,
    backgroundColor: "#fff9ec",
    transform: [{ rotate: "4deg" }],
    opacity: 0.9
  },
  questionPaper: {
    width: "92%",
    minHeight: 214,
    padding: 20,
    borderRadius: 30,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.96)",
    justifyContent: "space-between",
    gap: 16,
    transform: [{ rotate: "-2deg" }],
    ...paperShadow
  },
  questionTitle: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 34,
    fontWeight: "700",
    letterSpacing: 0
  },
  paperMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12
  },
  paperMetaText: {
    color: colors.softText,
    fontSize: 12,
    fontWeight: "800"
  },
  libraryQuestionCard: {
    minHeight: 116,
    gap: 14
  },
  questionCardTop: {
    minWidth: 0
  },
  questionCardFooter: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12
  },
  questionTagRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7
  },
  questionCardActionGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  favoriteButtonWrap: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center"
  },
  favoriteIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,253,248,0.72)",
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  favoriteIconButtonActive: {
    backgroundColor: colors.accentMist,
    borderColor: colors.accent,
    shadowColor: colors.accent,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 3
  },
  questionPracticeButton: {
    width: 86,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    ...paperShadow
  },
  questionPracticeText: {
    color: colors.onAccent,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "900"
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "900",
    flex: 1
  },
  tagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  tag: {
    minHeight: 28,
    paddingHorizontal: 11,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1
  },
  tag_accent: {
    backgroundColor: colors.accentMist,
    borderColor: colors.accentSoft
  },
  tag_neutral: {
    backgroundColor: "#fffaf1",
    borderColor: colors.line
  },
  tag_blue: {
    backgroundColor: "#f6f3ff",
    borderColor: colors.accentSoft
  },
  tagText_accent: {
    color: colors.accent
  },
  tagText_neutral: {
    color: colors.muted
  },
  tagText_blue: {
    color: colors.accentDark
  },
  tagText: {
    fontSize: 12,
    fontWeight: "800"
  },
  frameworkBox: {
    padding: 16,
    borderRadius: 22,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line
  },
  frameworkName: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 6
  },
  muted: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 22
  },
  voiceCard: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    padding: 16,
    borderRadius: 24,
    backgroundColor: "#f3efff",
    borderWidth: 1,
    borderColor: colors.accentSoft
  },
  voiceKicker: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "900"
  },
  flex: {
    flex: 1
  },
  voiceTitle: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 18,
    fontWeight: "900"
  },
  recordButton: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center",
    ...softShadow
  },
  recordingButton: {
    backgroundColor: colors.accentDark,
    shadowColor: colors.accent,
    shadowOpacity: 0.34
  },
  recordButtonPending: {
    backgroundColor: colors.accentDark,
    opacity: 0.82
  },
  recordText: {
    color: colors.onAccent,
    fontSize: 20,
    fontWeight: "900"
  },
  audioReviewSection: {
    gap: 9
  },
  audioReviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  audioReviewTitle: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "900"
  },
  audioControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  audioPlayButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    ...paperShadow
  },
  audioTimeline: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  audioProgressHitArea: {
    height: 24,
    justifyContent: "center"
  },
  audioProgressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.accentMist,
    overflow: "hidden"
  },
  audioProgressFill: {
    height: "100%",
    minWidth: 2,
    borderRadius: 999
  },
  audioTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  audioTime: {
    color: colors.softText,
    fontSize: 10,
    lineHeight: 13,
    fontVariant: ["tabular-nums"]
  },
  inputHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 10
  },
  inputLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900"
  },
  inputHint: {
    color: colors.softText,
    fontSize: 12,
    fontWeight: "700"
  },
  answerInput: {
    minHeight: 170,
    padding: 16,
    borderRadius: 22,
    backgroundColor: "#fffdf8",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 22
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center"
  },
  primaryButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accent,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    ...paperShadow
  },
  disabledButton: {
    opacity: 0.62
  },
  primaryButtonFull: {
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: colors.accent,
    borderWidth: 1,
    borderColor: colors.accent,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14
  },
  primaryButtonText: {
    color: colors.onAccent,
    fontWeight: "900",
    fontSize: 15
  },
  secondaryButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: "#fffdf8",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  secondaryButtonFull: {
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: "#fffdf8",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  secondaryButtonText: {
    color: colors.ink,
    fontWeight: "900",
    fontSize: 15
  },
  ghostPill: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "#fffdf8",
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center"
  },
  ghostPillText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "900"
  },
  practiceCompleteCard: {
    padding: 16,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.78)",
    borderWidth: 1,
    borderColor: colors.line,
    gap: 14,
    ...paperShadow
  },
  practiceCompleteHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12
  },
  practiceCompleteIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#eef7ef",
    borderWidth: 1,
    borderColor: "#d8ebdc",
    alignItems: "center",
    justifyContent: "center"
  },
  feedbackCard: {
    padding: 18,
    borderRadius: 28,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
    ...softShadow
  },
  scoreHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14
  },
  scoreBadge: {
    width: 76,
    height: 76,
    borderRadius: 26,
    backgroundColor: colors.accentMist,
    borderWidth: 1,
    borderColor: colors.accentSoft,
    alignItems: "center",
    justifyContent: "center"
  },
  bigScore: {
    color: colors.accent,
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 38,
    fontWeight: "700"
  },
  scoreUnit: {
    color: colors.accentDark,
    fontSize: 12,
    fontWeight: "900"
  },
  reportTitle: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: "700",
    marginBottom: 4
  },
  reportPanel: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12
  },
  scoreLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9
  },
  scoreLabel: {
    width: 72,
    color: colors.ink,
    fontSize: 13,
    fontWeight: "800"
  },
  scoreTrack: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    backgroundColor: colors.neutral,
    overflow: "hidden"
  },
  scoreFill: {
    height: 5,
    backgroundColor: colors.accent
  },
  scoreValue: {
    width: 34,
    textAlign: "right",
    color: colors.muted,
    fontSize: 13,
    fontWeight: "800"
  },
  listItem: {
    flex: 1,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 22
  },
  listRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10
  },
  listMarker: {
    width: 6,
    height: 6,
    marginTop: 8,
    borderRadius: 3,
    backgroundColor: colors.accent
  },
  feedbackSection: {
    gap: 9,
    paddingTop: 4
  },
  answerBlock: {
    padding: 15,
    borderRadius: 22,
    backgroundColor: "#fffaf1",
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8
  },
  sourceText: {
    marginTop: 6,
    color: colors.accent,
    fontSize: 12,
    fontWeight: "900"
  },
  sectionTitle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  sectionHeading: {
    color: colors.ink,
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: "700"
  },
  sectionMeta: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700"
  },
  filterRow: {
    gap: 8,
    paddingBottom: 2
  },
  filterChip: {
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.74)",
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  filterChipActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent
  },
  filterText: {
    color: colors.muted,
    fontWeight: "800"
  },
  filterTextActive: {
    color: colors.onAccent
  },
  importCard: {
    padding: 17,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
    ...paperShadow
  },
  importScreen: {
    gap: 20
  },
  importPageIntro: {
    paddingHorizontal: 4,
    gap: 7
  },
  importHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12
  },
  importCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6
  },
  importInput: {
    minHeight: 118,
    padding: 14,
    borderRadius: 22,
    backgroundColor: "#fffdf8",
    borderWidth: 1,
    borderColor: colors.lineStrong,
    color: colors.ink,
    fontSize: 14,
    lineHeight: 22
  },
  importPageInput: {
    minHeight: 220
  },
  empty: {
    padding: 18,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.68)",
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.muted,
    lineHeight: 22
  },
  questionList: {
    gap: 10
  },
  nextStepCard: {
    padding: 16,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 8,
    ...paperShadow
  },
  loadingHead: {
    gap: 4
  },
  skeletonStack: {
    gap: 9,
    paddingTop: 2
  },
  skeletonLineWide: {
    height: 12,
    width: "92%",
    borderRadius: 999,
    backgroundColor: colors.accentMist
  },
  skeletonLine: {
    height: 12,
    width: "72%",
    borderRadius: 999,
    backgroundColor: colors.neutral
  },
  skeletonLineShort: {
    height: 12,
    width: "46%",
    borderRadius: 999,
    backgroundColor: colors.butterSoft
  },
  tabBarDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 14,
    paddingHorizontal: 14,
    alignItems: "center"
  },
  tabBar: {
    width: "100%",
    maxWidth: 760,
    minHeight: 76,
    padding: 6,
    borderRadius: 30,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.98)",
    flexDirection: "row",
    gap: 6,
    ...softShadow
  },
  tabItem: {
    flex: 1,
    minHeight: 60,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: "transparent"
  },
  tabItemActive: {
    backgroundColor: colors.accentMist,
    borderColor: colors.accentSoft
  },
  tabIconShell: {
    width: 34,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent"
  },
  tabIconShellActive: {
    backgroundColor: "transparent"
  },
  practiceIcon: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center"
  },
  practiceRing: {
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.muted
  },
  practiceNeedle: {
    position: "absolute",
    width: 8,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.muted,
    transform: [{ rotate: "-38deg" }]
  },
  libraryIcon: {
    width: 20,
    height: 20
  },
  libraryBook: {
    position: "absolute",
    left: 3,
    top: 2,
    width: 14,
    height: 16,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.muted
  },
  librarySpine: {
    position: "absolute",
    left: 7,
    top: 4,
    width: 2,
    height: 12,
    borderRadius: 2,
    backgroundColor: colors.muted
  },
  libraryLine: {
    position: "absolute",
    left: 11,
    top: 7,
    width: 4,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.muted
  },
  profileIcon: {
    width: 20,
    height: 20,
    alignItems: "center"
  },
  profileHead: {
    width: 8,
    height: 8,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.muted
  },
  profileBody: {
    marginTop: 3,
    width: 16,
    height: 7,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderWidth: 2,
    borderBottomWidth: 0,
    borderColor: colors.muted
  },
  iconStrokeActive: {
    borderColor: colors.accent
  },
  iconFillActive: {
    backgroundColor: colors.accent
  },
  tabLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "900"
  },
  tabLabelActive: {
    color: colors.accentDark
  }
});
