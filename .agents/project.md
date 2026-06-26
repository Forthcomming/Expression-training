# Project Rules

## Voice Transcription

- Browser `MediaRecorder` output such as `audio/webm` is for playback only. Never label WebM container bytes as raw `pcm` when sending audio to Tencent ASR.
- For post-recording Web transcription, capture 16 kHz mono PCM through `AudioContext`, encode it as a standard WAV file, and send it with `Content-Type: audio/wav`.
- The transcription server must reject unsupported formats instead of silently falling back to PCM.
- When changing transcription, inspect the existing provider configuration first, then verify `/health` and run one end-to-end WAV transcription request before reporting completion.
- Reuse the established transcription pipeline and validation steps without repeatedly asking the user to reconfirm the same implementation details.
