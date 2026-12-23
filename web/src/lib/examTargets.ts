// profile.yaml の試験目標日（target_exam.milestones）を取り出して検証する。
// PWA のビルド時設定（web/vite.config.ts）と CLI（scripts/coach_cli.mjs）の両方から使うため、
// Node の型注釈の除去でそのまま実行できる構文だけを使う。

export interface ExamTargets {
  gakka: string;
  ginou: string;
}

declare const __EXAM_TARGETS__: Readonly<ExamTargets>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function readMilestoneDate(
  milestones: Record<string, unknown>,
  key: string,
): string {
  const value = milestones[key];
  if (typeof value !== 'string' || !isValidCalendarDate(value)) {
    throw new Error(
      `profile.yaml: target_exam.milestones.${key} must be a valid YYYY-MM-DD date string`,
    );
  }
  return value;
}

/** YAML をパース済みの profile.yaml から学科・技能の目標日を取り出して検証する */
export function extractExamTargets(profile: unknown): ExamTargets {
  const milestones = (
    profile as { target_exam?: { milestones?: unknown } } | null | undefined
  )?.target_exam?.milestones;
  if (
    typeof milestones !== 'object' ||
    milestones === null ||
    Array.isArray(milestones)
  ) {
    throw new Error('profile.yaml: target_exam.milestones must be a mapping');
  }
  const map = milestones as Record<string, unknown>;
  return {
    gakka: readMilestoneDate(map, 'gakka_cbt_target_date'),
    ginou: readMilestoneDate(map, 'ginou_exam_date'),
  };
}

export function getExamTargets(
  targets: Readonly<ExamTargets> = __EXAM_TARGETS__,
): Readonly<ExamTargets> {
  return targets;
}
