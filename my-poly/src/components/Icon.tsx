// D안의 선 아이콘(24 좌표, 선 2px). 장식이므로 항상 글자와 함께 쓴다.
const PATHS = {
  jobs: "M6 7h12a3 3 0 013 3v7a3 3 0 01-3 3H6a3 3 0 01-3-3v-7a3 3 0 013-3zM9 7V5a2 2 0 012-2h2a2 2 0 012 2v2",
  startup: "M12 3a6 6 0 013 11v3H9v-3a6 6 0 013-11zM10 21h4",
  housing: "M3 11l9-8 9 8M5 10v10h14V10",
  finance: "M12 3a9 9 0 100 18 9 9 0 000-18zM8 9l2 6 2-5 2 5 2-6",
  education: "M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5",
  welfare: "M12 20S3 15 3 9a5 5 0 019-3 5 5 0 019 3c0 6-9 11-9 11z",
  culture: "M9 18V5l10-2v13M6 15a3 3 0 100 6 3 3 0 000-6zM16 13a3 3 0 100 6 3 3 0 000-6z",
  etc: "M5 12h.01M12 12h.01M19 12h.01",
  arrow: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  chevron: "M9 6l6 6-6 6",
  check: "M5 12l5 5 9-10",
  question: "M9 9a3 3 0 116 0c0 2-3 2-3 5M12 18h.01",
  minus: "M6 12h12",
  clock: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7h.01",
  close: "M6 6l12 12M18 6L6 18",
  phone: "M5 4h4l2 5-3 2a11 11 0 005 5l2-3 5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const WARM = new Set<string>(["startup", "finance", "education", "culture"]);
/** 분야별 색은 모든 화면에서 같다 (design-system 6절). */
export function CategoryTile({ category, large = false }: { category: IconName; large?: boolean }) {
  return (
    <span className={`tile ${large ? "tile-lg" : ""} ${WARM.has(category) ? "tile-warm" : "tile-violet"}`}>
      <Icon name={category} />
    </span>
  );
}
