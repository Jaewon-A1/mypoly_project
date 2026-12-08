// AD-02 검수 목록. 거르기는 주소의 값으로 서버에서 한다.
import { CATEGORIES } from "../../../src/domain/model/common.ts";
import { type Filters, listPolicies } from "../../server/repository.ts";
import { categoryName, DraftBadge, LevelBadge, PublishBadge, RecruitBadge, RECRUIT_LABEL, when } from "../ui.tsx";

export const dynamic = "force-dynamic";

const KEYS = ["q", "category", "source", "region", "draft", "publish", "recruit", "review"] as const;

export default async function Policies({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? params[key].slice(0, 100) : "");
  const filters = Object.fromEntries(KEYS.map((k) => [k, one(k)])) as Filters;
  const { items, total, page, pages, sources, regions } = await listPolicies(filters, Number(one("page")));
  const link = (n: number) => `/policies?${new URLSearchParams({ ...Object.fromEntries(KEYS.map((k) => [k, one(k)]).filter(([, v]) => v)), page: String(n) })}`;
  const select = (name: string, label: string, options: [string, string][]) => (
    <label>{label}
      <select name={name} defaultValue={one(name)}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <h1>정책 검수 목록</h1>
      <p className="sub">{total}건. 초안 상태와 공개 상태는 서로 다른 값이에요. 순위: 모집 중 전국 → 경기 → 광명·안양 → 신청 예정 → 기타.</p>
      <form className="card row" method="get" aria-label="목록 거르기">
        <label>정책 이름<input name="q" defaultValue={one("q")} /></label>
        {select("category", "분야", [["", "전체"], ...CATEGORIES.map((c): [string, string] => [c, categoryName(c)])])}
        {select("source", "출처", [["", "전체"], ...sources.map((s): [string, string] => [s, s])])}
        {select("region", "지역", [["", "전체"], ["nationwide", "전국"], ...regions.map((r): [string, string] => [r, r])])}
        {select("draft", "초안 상태", [["", "전체"], ["none", "초안 없음"], ["draft", "작성 중"], ["submitted", "검수 대기"], ["reviewed", "게시 승인 대기"]])}
        {select("publish", "게시 상태", [["", "전체"], ["visible", "공개 중"], ["published", "게시됨(권한 무관)"], ["held", "보류"], ["withdrawn", "중단"]])}
        {select("recruit", "모집 상태", [["", "마감 제외"], ["all", "전체"], ...Object.entries(RECRUIT_LABEL)])}
        {one("review") && <input type="hidden" name="review" value={one("review")} />}
        <button type="submit" className="primary">찾기</button>
        <a className="button" href="/policies">지우기</a>
      </form>
      <div className="card scroll">
        {items.length === 0 ? <p>조건에 맞는 정책이 없어요. 거르기를 지워 보세요.</p> : (
          <table>
            <thead><tr><th>순위</th><th>정책</th><th>분야·출처</th><th>모집</th><th>초안 상태</th><th>공개 상태</th><th>공개본 최저 수준</th><th>미확인 조건</th><th>최근 수정</th></tr></thead>
            <tbody>{items.map((p) => (
              <tr key={p.id}>
                <td>{p.tier}</td>
                <td><a href={`/policies/${p.id}`}>{p.title}</a>{p.anomaly && <> <span className="b err">✕ 충돌·이상</span></>}</td>
                <td>{categoryName(p.category)}<br />{p.sourceId}</td>
                <td className="nowrap"><RecruitBadge status={p.recruit} />{p.deadline && <><br />{p.deadline}</>}</td>
                <td><DraftBadge state={p.draftState} /></td>
                <td><PublishBadge state={p.publishState} visible={p.visible} /></td>
                <td><LevelBadge level={p.minLevel} /></td>
                <td>{p.unconfirmed}</td>
                <td className="nowrap">{when(p.updatedAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <nav aria-label="쪽 이동">
        {page > 1 && <a href={link(page - 1)}>이전</a>}
        <span>{page} / {pages}쪽</span>
        {page < pages && <a href={link(page + 1)}>다음</a>}
      </nav>
    </>
  );
}
