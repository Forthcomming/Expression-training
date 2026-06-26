import AsyncStorage from "@react-native-async-storage/async-storage";

const KEYS = {
  records: "interview-training-records",
  answers: "interview-training-answers",
  favorites: "interview-training-favorites",
  customQuestions: "interview-training-custom-questions"
};

export async function loadTrainingState() {
  const entries = await AsyncStorage.multiGet(Object.values(KEYS));
  const values = Object.fromEntries(entries);
  return {
    records: parseArray(values[KEYS.records]),
    answers: parseArray(values[KEYS.answers]),
    favorites: parseArray(values[KEYS.favorites]),
    customQuestions: parseArray(values[KEYS.customQuestions])
  };
}

export async function saveTrainingState(state) {
  await AsyncStorage.multiSet([
    [KEYS.records, JSON.stringify(state.records)],
    [KEYS.answers, JSON.stringify(state.answers)],
    [KEYS.favorites, JSON.stringify(state.favorites)],
    [KEYS.customQuestions, JSON.stringify(state.customQuestions || [])]
  ]);
}

function parse(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function parseArray(value) {
  const parsed = parse(value, []);
  return Array.isArray(parsed) ? parsed : [];
}
