// Workload score: how full a day or week is, from task estimates (which learn from your "how was it?" answers).
// 0-10 where 7 = exactly your daily goal. Labels are what a person would say, not numbers alone.
export function load(mins, budget, days = 1) {
  const cap = Math.max(30, budget) * days;
  const score = Math.min(10, Math.round(mins / cap * 70) / 10);
  const label = score === 0 ? 'Free' : score < 2.5 ? 'Light' : score < 5 ? 'Moderate' : score < 7.5 ? 'Busy' : 'Heavy';
  return { score, label, level: score === 0 ? 0 : score < 2.5 ? 1 : score < 5 ? 2 : score < 7.5 ? 3 : 4, mins };
}
