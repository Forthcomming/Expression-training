const questions = [
  {
    id: "intro-ai-pm",
    title: "请用 1 分钟介绍自己，并突出 AI 产品相关优势",
    category: "自我介绍",
    difficulty: "基础",
    tags: ["结构", "岗位匹配", "AI 理解"],
    framework: "PREP",
    guide: "Point 结论先行 → Reason 给出原因 → Example 用项目/数据证明 → Point 回扣岗位匹配。",
    points: ["先明确你适合 AI 产品经理", "用 1-2 个经历证明产品、技术理解或数据意识", "收束到岗位价值"]
  },
  {
    id: "project-ai",
    title: "介绍一个你主导或深度参与的 AI 产品项目",
    category: "项目经历",
    difficulty: "中等",
    tags: ["结构", "量化", "产品感"],
    framework: "STAR",
    guide: "Situation 交代场景 → Task 明确目标 → Action 拆解决策和推进 → Result 用指标呈现结果。",
    points: ["避免流水账", "说明你的关键判断", "补充使用率、转化率、效率提升等结果"]
  },
  {
    id: "agent-value",
    title: "你如何判断一个 AI Agent 产品是否有价值",
    category: "AI 产品理解",
    difficulty: "中等",
    tags: ["逻辑", "AI 理解", "产品感"],
    framework: "SCQA",
    guide: "Situation 场景 → Complication 痛点 → Question 判断标准 → Answer 从用户、技术、商业三层回答。",
    points: ["提出判断维度", "体现 AI 能力边界", "兼顾用户价值和商业价值"]
  },
  {
    id: "student-assistant",
    title: "设计一个面向大学生的 AI 学习助手",
    category: "产品设计",
    difficulty: "中等",
    tags: ["产品感", "逻辑", "AI 理解"],
    framework: "用户-场景-方案-指标",
    guide: "先锁定目标用户和高频场景，再给核心功能、差异化和验证指标。",
    points: ["明确具体人群", "不要堆功能", "给出成功指标"]
  },
  {
    id: "retention-drop",
    title: "如果某 AI 功能留存下降，你如何分析",
    category: "数据分析",
    difficulty: "高压",
    tags: ["逻辑", "量化", "产品感"],
    framework: "指标拆解",
    guide: "先定义留存口径，再从用户分层、链路漏斗、功能质量、外部变化排查。",
    points: ["确认数据口径", "分层定位问题", "提出验证和修复方案"]
  },
  {
    id: "ai-writing-research",
    title: "你会如何调研 AI 写作工具的真实需求",
    category: "用户研究",
    difficulty: "基础",
    tags: ["结构", "产品感", "逻辑"],
    framework: "目标-样本-方法-产出",
    guide: "先说明调研目标，再定义样本、访谈/问卷/行为数据方法和需求优先级产出。",
    points: ["避免只说发问卷", "说明样本分层", "输出可落地需求"]
  },
  {
    id: "pricing-ai-tool",
    title: "你如何设计 AI 工具的付费策略",
    category: "商业化",
    difficulty: "高压",
    tags: ["逻辑", "产品感", "量化"],
    framework: "价值-分层-价格-验证",
    guide: "先判断用户愿付费的价值点，再设计套餐分层、权益边界和 A/B 验证指标。",
    points: ["区分免费和付费权益", "给出价格锚点", "关注转化和留存"]
  },
  {
    id: "cross-team",
    title: "讲一次你推动跨团队协作的经历",
    category: "行为面试",
    difficulty: "中等",
    tags: ["结构", "岗位匹配", "表达精炼"],
    framework: "STAR",
    guide: "突出冲突或约束、你的推动动作、协作机制和可量化结果。",
    points: ["说清阻力", "体现沟通和推进", "用结果证明影响"]
  },
  {
    id: "challenge-project",
    title: "如果面试官质疑你的项目价值，你如何回应",
    category: "压力追问",
    difficulty: "高压",
    tags: ["结论先行", "逻辑", "表达精炼"],
    framework: "承认-澄清-证明-反思",
    guide: "先稳定回应，再澄清评价口径，用数据和用户反馈证明价值，最后说明改进空间。",
    points: ["不要防御式反驳", "先确认质疑点", "用事实和复盘回应"]
  }
];

const scoreLabels = [
  ["conclusion", "结论先行"],
  ["structure", "结构清晰"],
  ["logic", "逻辑完整"],
  ["quantification", "量化支撑"],
  ["fit", "岗位匹配"],
  ["concise", "表达精炼"]
];

const state = {
  view: "today",
  currentIndex: 0,
  overrideQuestionId: null,
  dailySize: 5,
  timerSeconds: 180,
  timerId: null,
  latestFeedback: null,
  installPrompt: null,
  recognition: null,
  isRecording: false,
  records: load("interview-training-records", []),
  answers: load("interview-training-answers", []),
  drafts: load("interview-training-drafts", {}),
  favorites: load("interview-training-favorites", [])
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function persist() {
  localStorage.setItem("interview-training-records", JSON.stringify(state.records));
  localStorage.setItem("interview-training-answers", JSON.stringify(state.answers));
  localStorage.setItem("interview-training-drafts", JSON.stringify(state.drafts));
  localStorage.setItem("interview-training-favorites", JSON.stringify(state.favorites));
}

function getDailyQuestions() {
  return questions.slice(0, state.dailySize);
}

function currentQuestion() {
  if (state.overrideQuestionId) {
    return questions.find((question) => question.id === state.overrideQuestionId) || getDailyQuestions()[0];
  }
  const daily = getDailyQuestions();
  return daily[state.currentIndex % daily.length];
}

function switchView(view) {
  state.view = view;
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $$(".view").forEach((section) => section.classList.toggle("active", section.id === `view-${view}`));
  renderAll();
}

function renderCurrentQuestion() {
  const question = currentQuestion();
  $("#question-category").textContent = question.category;
  $("#question-difficulty").textContent = question.difficulty;
  $("#question-title").textContent = question.title;
  $("#framework-name").textContent = question.framework;
  $("#framework-guide").textContent = question.guide;
  $("#question-tags").innerHTML = question.tags.map((tag) => `<span class="pill blue">${tag}</span>`).join("");

  $("#answer-input").value = state.drafts[question.id] || "";
  $$("#structured-input textarea").forEach((input) => {
    input.value = "";
  });
  hideFeedback();
  resetTimer();
}

function resetTimer() {
  clearInterval(state.timerId);
  state.timerSeconds = 180;
  updateTimer();
  if ($("#timed-toggle").checked) {
    state.timerId = setInterval(() => {
      state.timerSeconds -= 1;
      updateTimer();
      if (state.timerSeconds <= 0) {
        clearInterval(state.timerId);
        toast("时间到，可以提交当前回答查看反馈");
      }
    }, 1000);
  }
}

function updateTimer() {
  const minutes = String(Math.max(0, Math.floor(state.timerSeconds / 60))).padStart(2, "0");
  const seconds = String(Math.max(0, state.timerSeconds % 60)).padStart(2, "0");
  $("#timer").textContent = `${minutes}:${seconds}`;
}

function renderDailyList() {
  const daily = getDailyQuestions();
  const completedIds = new Set(todayRecords().map((record) => record.questionId));
  $("#today-progress").textContent = `${completedIds.size}/${daily.length}`;
  $("#daily-summary").textContent = `覆盖 ${new Set(daily.flatMap((item) => item.tags)).size} 个能力标签`;
  $("#daily-question-list").innerHTML = daily.map((question, index) => questionCard(question, {
    index,
    completed: completedIds.has(question.id)
  })).join("");
}

function questionCard(question, options = {}) {
  const status = options.completed ? "已练" : recordFor(question.id) ? "已练过" : "未练";
  const favorite = state.favorites.includes(question.id);
  return `
    <article class="question-card">
      <div>
        <h4>${question.title}</h4>
        <div class="question-meta">
          <span class="pill">${question.category}</span>
          <span class="pill neutral">${question.difficulty}</span>
          <span class="pill blue">${question.framework}</span>
          <span class="pill ${status === "未练" ? "neutral" : ""}">${status}</span>
        </div>
      </div>
      <div class="question-actions">
        <button class="icon-button ${favorite ? "active" : ""}" title="收藏" data-favorite="${question.id}" type="button">★</button>
        <button class="secondary-button" data-practice="${question.id}" type="button">训练</button>
      </div>
    </article>
  `;
}

function renderLibrary() {
  const category = $("#filter-category").value;
  const difficulty = $("#filter-difficulty").value;
  const tag = $("#filter-tag").value;
  const filtered = questions.filter((question) => {
    return (!category || question.category === category)
      && (!difficulty || question.difficulty === difficulty)
      && (!tag || question.tags.includes(tag));
  });
  $("#library-list").innerHTML = filtered.map((question) => questionCard(question)).join("") || `<p class="empty-state">没有匹配题目。</p>`;
}

function initFilters() {
  const categories = [...new Set(questions.map((question) => question.category))];
  const difficulties = [...new Set(questions.map((question) => question.difficulty))];
  const tags = [...new Set(questions.flatMap((question) => question.tags))];
  fillSelect("#filter-category", "全部分类", categories);
  fillSelect("#filter-difficulty", "全部难度", difficulties);
  fillSelect("#filter-tag", "全部标签", tags);
}

function fillSelect(selector, label, values) {
  const select = $(selector);
  select.innerHTML = [`<option value="">${label}</option>`, ...values.map((value) => `<option value="${value}">${value}</option>`)].join("");
}

function getAnswerText() {
  if (!$("#structured-toggle").checked) {
    return $("#answer-input").value.trim();
  }
  return $$("#structured-input textarea")
    .map((input) => `${input.dataset.part}：${input.value.trim()}`)
    .filter((line) => !line.endsWith("："))
    .join("\n");
}

function submitAnswer() {
  const answer = getAnswerText();
  if (answer.length < 8) {
    toast("回答太短了，先补充背景、行动和结果");
    return;
  }
  const question = currentQuestion();
  const feedback = createFeedback(question, answer);
  const record = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    questionId: question.id,
    questionTitle: question.title,
    category: question.category,
    difficulty: question.difficulty,
    tags: question.tags,
    framework: question.framework,
    answer,
    feedback,
    mode: $("#timed-toggle").checked ? "限时" : "普通",
    duration: 180 - state.timerSeconds,
    createdAt: new Date().toISOString()
  };
  state.records.unshift(record);
  state.latestFeedback = record;
  delete state.drafts[question.id];
  persist();
  renderFeedback(record);
  renderAll();
  toast("反馈已生成，本题记录已保存");
}

function createFeedback(question, answer) {
  const answerLength = answer.length;
  const hasNumber = /\d|%|倍|分钟|小时|天|周|月|人|次|万|千/.test(answer);
  const hasConclusion = /^(我认为|我的结论|结论|我会|核心|首先|可以从|适合|价值在于|关键是)/.test(answer.trim());
  const hasStructureWords = /(第一|第二|第三|首先|其次|最后|背景|目标|行动|结果|复盘|原因|例如|所以|因此)/.test(answer);
  const hasAi = /(AI|大模型|Agent|模型|算法|prompt|智能|自动化|生成式)/i.test(answer);
  const hasProduct = /(用户|场景|需求|指标|留存|转化|体验|商业|价值|功能|方案)/.test(answer);
  const sentenceCount = answer.split(/[。！？\n]/).filter(Boolean).length;

  const scores = {
    conclusion: clamp((hasConclusion ? 78 : 52) + Math.min(12, Math.floor(answerLength / 80))),
    structure: clamp((hasStructureWords ? 76 : 50) + Math.min(14, sentenceCount * 2)),
    logic: clamp(58 + (hasStructureWords ? 14 : 0) + (hasProduct ? 10 : 0) + Math.min(10, sentenceCount)),
    quantification: clamp(hasNumber ? 84 : 46),
    fit: clamp(58 + (hasAi ? 16 : 0) + (hasProduct ? 14 : 0)),
    concise: clamp(answerLength > 520 ? 62 : answerLength < 80 ? 58 : 82)
  };
  const total = Math.round(Object.values(scores).reduce((sum, score) => sum + score, 0) / 6);
  const issues = [];
  const suggestions = [];

  if (!hasConclusion) {
    issues.push("开头没有直接给出判断或结论，面试官需要等待较久才能抓到核心观点。");
    suggestions.push("第一句话直接回答问题，例如“我认为这个问题的关键在于...”或“我会从三层判断...”。");
  }
  if (!hasStructureWords) {
    issues.push("回答缺少清晰分层，信息点容易堆在一起。");
    suggestions.push(`按 ${question.framework} 展开，并用“首先、其次、最后”标出层次。`);
  }
  if (!hasNumber) {
    issues.push("论据偏抽象，暂时缺少指标、规模或结果数据支撑。");
    suggestions.push("补充可验证数据类型，例如使用人数、留存、转化、效率提升、满意度或节省时间。");
  }
  if (!hasAi && question.tags.includes("AI 理解")) {
    issues.push("AI 产品相关能力露出不足，没有体现模型能力、使用边界或落地判断。");
    suggestions.push("加入对 AI 能力边界、用户场景适配或评估指标的判断。");
  }
  if (answerLength > 520) {
    issues.push("回答略长，面试现场可能显得铺垫过多。");
    suggestions.push("压缩背景描述，把重点放在判断、行动和结果上。");
  }
  if (issues.length === 0) {
    issues.push("整体表达完整，可以进一步提升亮点密度和岗位匹配度。");
    suggestions.push("把最能证明产品判断力的一句话前置，并补充一个可复用的关键指标。");
  }

  return {
    total,
    scores,
    diagnosis: makeDiagnosis(total, hasConclusion, hasNumber),
    issues: issues.slice(0, 3),
    suggestions: suggestions.slice(0, 3),
    optimized: makeOptimizedAnswer(question, answer, { hasNumber }),
    followups: makeFollowups(question)
  };
}

function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function makeDiagnosis(total, hasConclusion, hasNumber) {
  if (total >= 82) return "你的回答结构较稳，已经具备面试场景下可复用的表达雏形。";
  if (!hasConclusion && !hasNumber) return "你的回答有内容基础，但结论出现较晚，且缺少结果数据。";
  if (!hasConclusion) return "你的信息量足够，但需要把核心判断提前到第一句话。";
  if (!hasNumber) return "你的结构基本清楚，下一步要用数字和案例增强可信度。";
  return "你的回答方向正确，可以继续压缩铺垫并强化岗位匹配。";
}

function makeOptimizedAnswer(question, answer, options) {
  const dataHint = options.hasNumber ? "结合已有数据，我会把结果放在结尾强化可信度。" : "如果暂无精确数据，我会补充使用人数、留存、转化或效率提升等可验证指标。";
  return `我的结论是：这道题需要围绕“${question.tags.join("、")}”来回答，并优先证明我能把 AI 能力转化为真实用户价值。按照 ${question.framework}，我会先说明场景和目标，再拆解关键行动：一是明确用户痛点和成功指标，二是判断 AI 能力是否适合该场景，三是通过小步验证降低不确定性。${dataHint} 最后我会回扣 AI 产品经理岗位，强调自己不仅能描述方案，也能用指标验证方案是否有效。`;
}

function makeFollowups(question) {
  const base = {
    "自我介绍": ["你最能证明 AI 产品能力的经历是哪一个？", "如果只保留 30 秒，你会删掉哪部分？"],
    "项目经历": ["这个项目里最关键的产品判断是什么？", "如果指标没有达成，你会如何复盘？"],
    "AI 产品理解": ["你如何区分伪需求和真实高频需求？", "这个判断框架如何落到一个具体产品？"],
    "产品设计": ["你的 MVP 会先做哪三个功能？", "你会用什么指标判断方案有效？"],
    "数据分析": ["你会先查哪一个漏斗节点？", "如何排除数据口径变化造成的误判？"],
    "用户研究": ["你如何避免访谈样本偏差？", "调研结论如何转成需求优先级？"],
    "商业化": ["免费版和付费版的边界在哪里？", "如果付费转化低，你会怎么调整？"],
    "行为面试": ["协作中最大的阻力是什么？", "你的行动和团队结果之间有什么因果关系？"],
    "压力追问": ["如果面试官继续追问数据真实性，你怎么回应？", "这个项目还有哪些不足？"]
  };
  return base[question.category] || ["你能否用一个具体例子证明？", "这个回答如何进一步量化？"];
}

function renderFeedback(record) {
  $("#feedback-empty").classList.add("hidden");
  $("#feedback-content").classList.remove("hidden");
  $("#score-total").textContent = record.feedback.total;
  $("#diagnosis").textContent = record.feedback.diagnosis;
  $("#score-bars").innerHTML = scoreLabels.map(([key, label]) => `
    <div class="score-bar">
      <span>${label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${record.feedback.scores[key]}%"></div></div>
      <strong>${record.feedback.scores[key]}</strong>
    </div>
  `).join("");
  $("#issue-list").innerHTML = record.feedback.issues.map((item) => `<li>${item}</li>`).join("");
  $("#suggestion-list").innerHTML = record.feedback.suggestions.map((item) => `<li>${item}</li>`).join("");
  $("#optimized-answer").textContent = record.feedback.optimized;
  $("#followup-list").innerHTML = record.feedback.followups.map((item) => `<li>${item}</li>`).join("");
}

function hideFeedback() {
  state.latestFeedback = null;
  $("#feedback-empty").classList.remove("hidden");
  $("#feedback-content").classList.add("hidden");
}

function renderStats() {
  const average = state.records.length
    ? Math.round(state.records.reduce((sum, record) => sum + record.feedback.total, 0) / state.records.length)
    : "--";
  $("#average-score").textContent = average;
  $("#streak-days").textContent = `${calculateStreak()} 天`;
  $("#weakness-label").textContent = weakestLabel();
}

function weakestLabel() {
  if (!state.records.length) return "待训练";
  const sums = Object.fromEntries(scoreLabels.map(([key]) => [key, 0]));
  state.records.forEach((record) => {
    scoreLabels.forEach(([key]) => {
      sums[key] += record.feedback.scores[key];
    });
  });
  const [key, label] = scoreLabels
    .map(([scoreKey, scoreLabel]) => [scoreKey, scoreLabel, sums[scoreKey] / state.records.length])
    .sort((a, b) => a[2] - b[2])[0];
  return label || key;
}

function todayRecords() {
  const today = new Date().toDateString();
  return state.records.filter((record) => new Date(record.createdAt).toDateString() === today);
}

function calculateStreak() {
  const days = new Set(state.records.map((record) => new Date(record.createdAt).toDateString()));
  let streak = 0;
  const cursor = new Date();
  while (days.has(cursor.toDateString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function renderRecords() {
  $("#record-count").textContent = `${state.records.length} 条`;
  $("#record-list").innerHTML = state.records.map((record) => `
    <article class="record-card">
      <h4>${record.questionTitle}</h4>
      <div class="record-meta">
        <span class="pill">${record.feedback.total} 分</span>
        <span class="pill neutral">${record.mode}训练</span>
        <span class="pill blue">${formatDate(record.createdAt)}</span>
      </div>
      <p>${record.feedback.diagnosis}</p>
    </article>
  `).join("") || `<p class="empty-state">还没有训练记录。完成一题后，这里会自动沉淀历史回答。</p>`;
  renderHeatmap();
  renderTrend();
}

function renderHeatmap() {
  const days = new Set(state.records.map((record) => new Date(record.createdAt).toDateString()));
  const cells = [];
  for (let i = 13; i >= 0; i -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    const done = days.has(date.toDateString());
    cells.push(`<div class="heat-cell ${done ? "done" : ""}" title="${formatDate(date.toISOString())}">${date.getDate()}</div>`);
  }
  $("#heatmap").innerHTML = cells.join("");
}

function renderTrend() {
  const latest = state.records.slice(0, 7).reverse();
  $("#score-trend").innerHTML = latest.map((record) => `
    <div class="trend-bar" style="height:${Math.max(18, record.feedback.total)}%">
      <span>${record.feedback.total}</span>
    </div>
  `).join("") || `<p class="empty-state">暂无趋势数据。</p>`;
}

function renderAnswers() {
  $("#answer-list").innerHTML = state.answers.map((answer) => `
    <article class="answer-card">
      <h4>${answer.questionTitle}</h4>
      <div class="answer-meta">
        <span class="pill">${answer.category}</span>
        <span class="pill blue">${answer.status}</span>
        <span class="pill neutral">${formatDate(answer.createdAt)}</span>
      </div>
      <p>${answer.optimized}</p>
      <div class="action-row compact">
        <button class="secondary-button" data-focus-answer="${answer.id}" type="button">${answer.status === "面试前复习" ? "取消重点" : "标为重点复习"}</button>
      </div>
    </article>
  `).join("") || `<p class="empty-state">还没有收藏答案。提交反馈后，可以把优化答案保存为标准答案。</p>`;
}

function renderReport() {
  const cards = scoreLabels.map(([key, label]) => {
    const value = state.records.length
      ? Math.round(state.records.reduce((sum, record) => sum + record.feedback.scores[key], 0) / state.records.length)
      : 0;
    return `
      <article class="report-card">
        <h4>${label}</h4>
        <p>${value ? `${value} 分` : "待训练"}</p>
      </article>
    `;
  });
  $("#report-grid").innerHTML = cards.join("");
  const weak = weakestLabel();
  $("#recommendation").textContent = state.records.length
    ? `下一轮优先训练“${weak}”。建议选择高压题，提交前检查第一句话是否给结论，并至少补充一个结果指标。`
    : "先完成一次训练，系统会根据你的得分生成建议。";
}

function renderAll() {
  renderDailyList();
  renderLibrary();
  renderStats();
  renderRecords();
  renderAnswers();
  renderReport();
}

function recordFor(questionId) {
  return state.records.find((record) => record.questionId === questionId);
}

function practiceQuestion(questionId) {
  const index = getDailyQuestions().findIndex((question) => question.id === questionId);
  if (index >= 0) {
    state.currentIndex = index;
    state.overrideQuestionId = null;
  } else {
    const question = questions.find((item) => item.id === questionId);
    if (question) {
      state.overrideQuestionId = question.id;
    }
  }
  switchView("today");
  renderCurrentQuestion();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function toggleFavorite(questionId) {
  state.favorites = state.favorites.includes(questionId)
    ? state.favorites.filter((id) => id !== questionId)
    : [...state.favorites, questionId];
  persist();
  renderAll();
}

function saveDraft() {
  const question = currentQuestion();
  const answer = getAnswerText();
  if (!answer) {
    toast("当前没有可保存的草稿");
    return;
  }
  state.drafts[question.id] = answer;
  persist();
  toast("草稿已保存");
}

function saveAnswer() {
  const record = state.latestFeedback || state.records[0];
  if (!record) {
    toast("请先提交一题获取反馈");
    return;
  }
  state.answers.unshift({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    recordId: record.id,
    questionId: record.questionId,
    questionTitle: record.questionTitle,
    category: record.category,
    original: record.answer,
    optimized: record.feedback.optimized,
    status: "已收藏",
    createdAt: new Date().toISOString()
  });
  persist();
  renderAnswers();
  toast("已保存到个人答案库");
}

function formatDate(value) {
  const date = new Date(value);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(node.timer);
  node.timer = setTimeout(() => node.classList.remove("show"), 2200);
}

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition;
}

function setupVoiceInput() {
  const SpeechRecognition = getSpeechRecognition();
  const recordButton = $("#record-toggle");
  const status = $("#voice-status");
  if (!SpeechRecognition) {
    status.textContent = "当前浏览器不支持语音转写，可以先使用文字输入；移动端 Chrome / Edge 支持较好。";
    recordButton.disabled = true;
    recordButton.textContent = "不可用";
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "zh-CN";
  recognition.continuous = true;
  recognition.interimResults = false;
  state.recognition = recognition;

  recognition.onstart = () => {
    state.isRecording = true;
    recordButton.classList.add("recording");
    recordButton.textContent = "停止";
    status.textContent = "正在听你回答，建议先说结论，再展开行动和结果。";
  };

  recognition.onend = () => {
    state.isRecording = false;
    recordButton.classList.remove("recording");
    recordButton.textContent = "录音";
    status.textContent = "录音已停止，可以继续编辑文本后提交反馈。";
  };

  recognition.onerror = () => {
    state.isRecording = false;
    recordButton.classList.remove("recording");
    recordButton.textContent = "录音";
    status.textContent = "语音转写失败，请检查麦克风权限，或切换为文字输入。";
  };

  recognition.onresult = (event) => {
    let transcript = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      if (event.results[index].isFinal) {
        transcript += event.results[index][0].transcript;
      }
    }
    appendTranscript(transcript);
  };
}

function appendTranscript(transcript) {
  const clean = transcript.trim();
  if (!clean) return;
  if ($("#structured-toggle").checked) {
    const firstPart = $("#structured-input textarea");
    firstPart.value = `${firstPart.value}${firstPart.value ? " " : ""}${clean}`;
    return;
  }
  const input = $("#answer-input");
  input.value = `${input.value}${input.value ? " " : ""}${clean}`;
}

function toggleRecording() {
  if (!state.recognition) return;
  if (state.isRecording) {
    state.recognition.stop();
  } else {
    try {
      state.recognition.start();
    } catch {
      toast("录音已经在启动中");
    }
  }
}

function clearAnswer() {
  $("#answer-input").value = "";
  $$("#structured-input textarea").forEach((input) => input.value = "");
  toast("回答已清空");
}

function setupInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installPrompt = event;
    $("#install-app").classList.remove("hidden");
  });
}

async function installApp() {
  if (!state.installPrompt) {
    toast("当前浏览器暂未提供安装入口，可用系统菜单添加到主屏幕");
    return;
  }
  state.installPrompt.prompt();
  await state.installPrompt.userChoice;
  state.installPrompt = null;
  $("#install-app").classList.add("hidden");
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  }
}

function bindEvents() {
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
  $$(".segmented").forEach((button) => {
    button.addEventListener("click", () => {
      state.dailySize = Number(button.dataset.dailySize);
      state.currentIndex = 0;
      state.overrideQuestionId = null;
      $$(".segmented").forEach((item) => item.classList.toggle("active", item === button));
      renderCurrentQuestion();
      renderAll();
    });
  });
  $("#timed-toggle").addEventListener("change", resetTimer);
  $("#structured-toggle").addEventListener("change", (event) => {
    $("#free-answer-wrap").classList.toggle("hidden", event.target.checked);
    $("#structured-input").classList.toggle("hidden", !event.target.checked);
  });
  $("#submit-answer").addEventListener("click", submitAnswer);
  $("#record-toggle").addEventListener("click", toggleRecording);
  $("#clear-voice").addEventListener("click", clearAnswer);
  $("#install-app").addEventListener("click", installApp);
  $("#next-question").addEventListener("click", () => {
    state.overrideQuestionId = null;
    state.currentIndex = (state.currentIndex + 1) % getDailyQuestions().length;
    renderCurrentQuestion();
  });
  $("#retry-question").addEventListener("click", () => {
    $("#answer-input").value = "";
    $$("#structured-input textarea").forEach((input) => input.value = "");
    hideFeedback();
    resetTimer();
  });
  $("#save-draft").addEventListener("click", saveDraft);
  $("#save-answer").addEventListener("click", saveAnswer);
  ["#filter-category", "#filter-difficulty", "#filter-tag"].forEach((selector) => {
    $(selector).addEventListener("change", renderLibrary);
  });
  document.addEventListener("click", (event) => {
    const practice = event.target.closest("[data-practice]");
    const favorite = event.target.closest("[data-favorite]");
    const focus = event.target.closest("[data-focus-answer]");
    if (practice) practiceQuestion(practice.dataset.practice);
    if (favorite) toggleFavorite(favorite.dataset.favorite);
    if (focus) {
      const answer = state.answers.find((item) => item.id === focus.dataset.focusAnswer);
      if (answer) answer.status = answer.status === "面试前复习" ? "已收藏" : "面试前复习";
      persist();
      renderAnswers();
    }
  });
}

initFilters();
setupInstallPrompt();
setupVoiceInput();
bindEvents();
registerServiceWorker();
renderCurrentQuestion();
renderAll();
