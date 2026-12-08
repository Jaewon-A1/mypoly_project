// 상태 표시와 값 설명. 색만으로 구분하지 않고 기호와 글자를 함께 쓴다.
import { CATEGORY_LABEL, type Category } from "../../src/domain/model/common.ts";
import type { ConditionRow } from "../../src/server/repositories/rows.ts";
import type { Item } from "../server/repository.ts";

const Badge = ({ tone, children }: { tone: "ok" | "warn" | "info" | "off" | "err"; children: string }) => <span className={`b ${tone}`}>{children}</span>;

export function PublishBadge({ state, visible }: { state: Item["publishState"]; visible: boolean }) {
  if (state === "withdrawn") return <Badge tone="err">✕ 공개 중단</Badge>;
  if (state === "held") return <Badge tone="off">– 공개 보류</Badge>;
  return visible ? <Badge tone="ok">✓ 공개 중</Badge> : <Badge tone="warn">! 게시됨·권한 없어 비공개</Badge>;
}

export function DraftBadge({ state }: { state: Item["draftState"] }) {
  if (state === "reviewed") return <Badge tone="ok">✓ 검수 완료 · 게시 승인 대기</Badge>;
  if (state === "submitted") return <Badge tone="warn">… 검수 대기</Badge>;
  if (state === "draft") return <Badge tone="info">✎ 초안 작성 중</Badge>;
  return <Badge tone="off">○ 초안 없음</Badge>;
}

export const LevelBadge = ({ level }: { level: number | null }) =>
  level === null ? <Badge tone="off">조건 없음</Badge> : <Badge tone={level === 4 ? "ok" : "warn"}>{level === 4 ? "✓ L4" : `L${level} · 미확인`}</Badge>;

const RECRUIT: Record<Item["recruit"], [tone: "info" | "off" | "warn", text: string]> = {
  open: ["info", "모집 중"], always: ["info", "상시"], upcoming: ["info", "모집 예정"], closed: ["off", "마감"], unknown: ["warn", "모집 여부 확인"],
};
export const RECRUIT_LABEL = Object.fromEntries(Object.entries(RECRUIT).map(([k, v]) => [k, v[1]]));
export const RecruitBadge = ({ status }: { status: Item["recruit"] }) => <Badge tone={RECRUIT[status][0]}>{RECRUIT[status][1]}</Badge>;

export const categoryName = (code: string) => CATEGORY_LABEL[code as Category] ?? code;

export const KIND: Record<string, string> = {
  age: "연령", region: "지역", employment: "취업 상태", education: "학력·재학", income: "소득", asset: "자산", household: "가구", housing: "주거", other: "기타",
};
export const CONSTRAINT: Record<string, string> = {
  none: "제한 없음(확인됨)", specified: "값이 정해진 조건", text_only: "서술형 · 확인 필요", unknown: "정보 없음(미확인)",
};
export const REVIEW_RESULT: Record<string, string> = { approved: "승인", needs_check: "추가 확인 필요", no_evidence: "근거 부족", rejected: "반려" };
export const PERMISSION: Record<string, string> = {
  collect: "수집", store: "저장", process: "가공", ai_transfer: "AI 전송", publish: "사용자 공개", commercial: "상업 이용",
};
export const EVENT: Record<string, string> = {
  created: "초안 생성", saved: "초안 수정", submitted: "검수 요청", reviewed: "전체 검수 완료", returned: "초안으로 반려", approved: "게시 승인",
  discarded: "초안 버림", condition_approved: "조건 승인", condition_needs_check: "조건 추가 확인 필요", condition_no_evidence: "조건 근거 부족",
  condition_rejected: "조건 반려", publish_published: "공개본 게시", publish_held: "공개 보류", publish_withdrawn: "공개 중단",
};

export const PERIOD: Record<string, string> = { fixed: "기간 있음", always: "상시", closed: "마감", unknown: "알 수 없음" };

export const valueText = (c: ConditionRow) => (c.value ? JSON.stringify(c.value) : c.constraint_state === "none" ? "제한 없음" : "값 없음");

export const when = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
