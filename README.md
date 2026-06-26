# 面试表达训练 App

面向 AI 产品经理方向求职者的移动端面试表达训练 App，技术路线已迁移为 Expo / React Native，可面向 iOS 与 Android 双端部署。

## 技术路线

- Expo + React Native：双端 App 开发与调试
- expo-audio：录音训练链路
- AsyncStorage：本地训练记录、答案库和收藏
- EAS Build：后续生成 iOS / Android 安装包并准备上架

旧版 PWA 原型已保留在 `legacy-web/`，用于产品逻辑和交互对照。

## 本地运行

安装依赖：

```bash
npm install
```

启动开发服务：

```bash
npm start
```

然后可用 Expo Go 扫码预览，或运行：

```bash
npm run ios
npm run android
```

## DeepSeek AI 反馈接口

DeepSeek API key 不放进 App 前端。项目通过本地代理服务调用 DeepSeek，App 只请求自己的反馈接口。

复制 `.env.example` 为 `.env`，并填入 DeepSeek API Key：

```bash
copy .env.example .env
```

```bash
DEEPSEEK_API_KEY=sk-your-deepseek-api-key
DEEPSEEK_MODEL=deepseek-v4-flash
DEEPSEEK_BASE_URL=https://api.deepseek.com
FEEDBACK_SERVER_PORT=8787
```

启动反馈服务：

```bash
npm run feedback:server
```

电脑 Web 预览默认会请求：

```text
http://127.0.0.1:8787/api/feedback
```

如果用手机 Expo Go 预览，需要把 `.env` 里的 `EXPO_PUBLIC_FEEDBACK_API_URL` 改成电脑局域网 IP，例如：

```bash
EXPO_PUBLIC_FEEDBACK_API_URL=http://192.168.1.10:8787/api/feedback
```

如果服务未启动、Key 未配置或接口失败，App 会自动使用本地评分兜底。

## 已实现功能

- 移动端底部 Tab 导航
- 今日 3/5 题训练
- 高频题库与筛选
- 文字作答与录音作答入口
- AI 反馈接口与本地兜底评分
- 优化答案保存
- 训练记录
- 个人答案库
- 能力报告

## 后续上线前建议

- 接入真实 AI 反馈接口
- 接入语音转文字服务
- 增加账号系统和云端训练记录
- 增加题库管理后台
- 配置 EAS Build、应用图标、启动屏和商店信息
