export const questions = [
  {
    id: "intro-ai-pm",
    title: "请用 1 分钟介绍自己，并突出 AI 产品相关优势",
    category: "自我介绍",
    difficulty: "基础",
    tags: ["结构", "岗位匹配", "AI 理解"],
    framework: "PREP",
    guide: "Point 结论先行 → Reason 给出原因 → Example 用项目/数据证明 → Point 回扣岗位匹配。"
  },
  {
    id: "project-ai",
    title: "介绍一个你主导或深度参与的 AI 产品项目",
    category: "项目经历",
    difficulty: "中等",
    tags: ["结构", "量化", "产品感"],
    framework: "STAR",
    guide: "Situation 交代场景 → Task 明确目标 → Action 拆解决策和推进 → Result 用指标呈现结果。"
  },
  {
    id: "agent-value",
    title: "你如何判断一个 AI Agent 产品是否有价值",
    category: "AI 产品理解",
    difficulty: "中等",
    tags: ["逻辑", "AI 理解", "产品感"],
    framework: "SCQA",
    guide: "Situation 场景 → Complication 痛点 → Question 判断标准 → Answer 从用户、技术、商业三层回答。"
  },
  {
    id: "student-assistant",
    title: "设计一个面向大学生的 AI 学习助手",
    category: "产品设计",
    difficulty: "中等",
    tags: ["产品感", "逻辑", "AI 理解"],
    framework: "用户-场景-方案-指标",
    guide: "先锁定目标用户和高频场景，再给核心功能、差异化和验证指标。"
  },
  {
    id: "retention-drop",
    title: "如果某 AI 功能留存下降，你如何分析",
    category: "数据分析",
    difficulty: "高压",
    tags: ["逻辑", "量化", "产品感"],
    framework: "指标拆解",
    guide: "先定义留存口径，再从用户分层、链路漏斗、功能质量、外部变化排查。"
  },
  {
    id: "ai-writing-research",
    title: "你会如何调研 AI 写作工具的真实需求",
    category: "用户研究",
    difficulty: "基础",
    tags: ["结构", "产品感", "逻辑"],
    framework: "目标-样本-方法-产出",
    guide: "先说明调研目标，再定义样本、访谈/问卷/行为数据方法和需求优先级产出。"
  },
  {
    id: "pricing-ai-tool",
    title: "你如何设计 AI 工具的付费策略",
    category: "商业化",
    difficulty: "高压",
    tags: ["逻辑", "产品感", "量化"],
    framework: "价值-分层-价格-验证",
    guide: "先判断用户愿付费的价值点，再设计套餐分层、权益边界和 A/B 验证指标。"
  },
  {
    id: "cross-team",
    title: "讲一次你推动跨团队协作的经历",
    category: "行为面试",
    difficulty: "中等",
    tags: ["结构", "岗位匹配", "表达精炼"],
    framework: "STAR",
    guide: "突出冲突或约束、你的推动动作、协作机制和可量化结果。"
  },
  {
    id: "challenge-project",
    title: "如果面试官质疑你的项目价值，你如何回应",
    category: "压力追问",
    difficulty: "高压",
    tags: ["结论先行", "逻辑", "表达精炼"],
    framework: "承认-澄清-证明-反思",
    guide: "先稳定回应，再澄清评价口径，用数据和用户反馈证明价值，最后说明改进空间。"
  }
];

export const scoreLabels = [
  ["conclusion", "结论先行"],
  ["structure", "结构清晰"],
  ["logic", "逻辑完整"],
  ["quantification", "量化支撑"],
  ["fit", "岗位匹配"],
  ["concise", "表达精炼"]
];
