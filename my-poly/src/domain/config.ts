// 맞춤도 배점·기준값·대응표 (matching 3.3). 값은 모두 (제안)이며 바꾸면 version을 올린다.
import type { Category } from "./model/common.ts";

export const MATCH_CONFIG = {
  version: "2026-12-07.1",
  weights: { situation: 30, interest: 30, goal: 25, region: 15 },
  situationMid: 15,
  interest: { primary: 30, secondary: 18, related: 9 },
  goalRelated: 12,
  region: { sigungu: 15, sido: 13, nationwide: 12, nationwideInPerson: 9, otherButOpen: 5 },
  highRelevance: 60,
  includeInC: 30,
  /** A+B가 이보다 적으면 탐색 범위를 넓힌다 (MQ-4) */
  expansionThreshold: 5,
  staleAfterDays: 30,
} as const;

export const RELATED_CATEGORIES: Record<Category, Category[]> = {
  jobs: ["startup", "education"],
  startup: ["jobs", "finance"],
  housing: ["finance"],
  finance: ["housing", "welfare"],
  education: ["jobs"],
  welfare: ["finance", "culture"],
  culture: ["welfare"],
  etc: [],
};

/** 대상 제한이 없는 정책이 어떤 상황에 도움이 될 수 있는지 */
export const SITUATION_HELPFUL: Record<string, Category[]> = {
  not_working: ["jobs", "education", "finance", "housing", "welfare", "culture"],
  working: ["finance", "housing", "education", "culture"],
  job_seeking: ["jobs", "education"],
  student: ["education", "jobs", "culture"],
  startup: ["startup", "finance"],
};

export const GOALS = ["get_job", "start_business", "move_out", "save_money", "build_skills", "health_care"] as const;
export const RELATED_GOALS: Record<(typeof GOALS)[number], (typeof GOALS)[number][]> = {
  get_job: ["build_skills"],
  build_skills: ["get_job"],
  move_out: ["save_money"],
  save_money: ["move_out"],
  start_business: ["build_skills"],
  health_care: [],
};
