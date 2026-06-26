import { scoreLabels } from "../data/questions";

export function createFeedback(question, answer) {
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
  const total = Math.round(Object.values(scores).reduce((sum, score) => sum + score, 0) / scoreLabels.length);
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
    source: "local",
    total,
    scores,
    diagnosis: makeDiagnosis(total, hasConclusion, hasNumber),
    issues: issues.slice(0, 3),
    suggestions: suggestions.slice(0, 3),
    optimized: makeOptimizedAnswer(question, { hasNumber }),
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

function makeOptimizedAnswer(question, options) {
  const dataHint = options.hasNumber
    ? "结合已有数据，我会把结果放在结尾强化可信度。"
    : "如果暂无精确数据，我会补充使用人数、留存、转化或效率提升等可验证指标。";

  return `我的结论是：这道题需要围绕“${question.tags.join("、")}”来回答，并优先证明我能把 AI 能力转化为真实用户价值。按照 ${question.framework}，我会先说明场景和目标，再拆解关键行动：一是明确用户痛点和成功指标，二是判断 AI 能力是否适合该场景，三是通过小步验证降低不确定性。${dataHint} 最后我会回扣 AI 产品经理岗位，强调自己不仅能描述方案，也能用指标验证方案是否有效。`;
}

function makeFollowups(question) {
  const byCategory = {
    自我介绍: ["你最能证明 AI 产品能力的经历是哪一个？", "如果只保留 30 秒，你会删掉哪部分？"],
    项目经历: ["这个项目里最关键的产品判断是什么？", "如果指标没有达成，你会如何复盘？"],
    "AI 产品理解": ["你如何区分伪需求和真实高频需求？", "这个判断框架如何落到一个具体产品？"],
    产品设计: ["你的 MVP 会先做哪三个功能？", "你会用什么指标判断方案有效？"],
    数据分析: ["你会先查哪一个漏斗节点？", "如何排除数据口径变化造成的误判？"],
    用户研究: ["你如何避免访谈样本偏差？", "调研结论如何转成需求优先级？"],
    商业化: ["免费版和付费版的边界在哪里？", "如果付费转化低，你会怎么调整？"],
    行为面试: ["协作中最大的阻力是什么？", "你的行动和团队结果之间有什么因果关系？"],
    压力追问: ["如果面试官继续追问数据真实性，你怎么回应？", "这个项目还有哪些不足？"]
  };

  return byCategory[question.category] || ["你能否用一个具体例子证明？", "这个回答如何进一步量化？"];
}
