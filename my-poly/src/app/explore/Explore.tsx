"use client";
// SC-09 분야별 탐색과 검색 (TK-114). 개인 정보가 없으므로 자격 판정을 표시하지 않는다.
import Link from "next/link";
import { useState } from "react";
import { ApiErrorBox } from "../../components/ApiErrorBox.tsx";
import { RegionSelect } from "../../components/FieldInput.tsx";
import { BrowseCard } from "../../components/PolicyCard.tsx";
import { Fold, Loading, StateBox } from "../../components/ui.tsx";
import { useApi } from "../../components/useApi.ts";
import { CATEGORIES, type Category } from "../../domain/model/common.ts";
import type { Recruit } from "../../domain/recruit.ts";
import { CATEGORY_SHORT, type RegionOption } from "../../shared/find.ts";

type Item = {
  id: string; title: string; categoryPrimary: Category; benefitText: string | null; recruit: Recruit;
};
type List = { items: Item[]; total: number; page: number; dataAsOf: string | null; partial: boolean };

const PAGE_SIZE = 20;

export function Explore({ regions, initialCategory }: { regions: RegionOption[]; initialCategory: Category | "" }) {
  const [category, setCategory] = useState<string>(initialCategory);
  const [status, setStatus] = useState("");
  const [region, setRegion] = useState<string | undefined>();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (category) params.set("category", category);
  if (status) params.set("status", status);
  if (region) params.set("regionCode", region);
  if (q) params.set("q", q);
  const { data, error, loading, retry } = useApi<List>(`/api/policies?${params}`);

  const change = (apply: () => void) => { apply(); setPage(1); };
  const clear = () => change(() => { setCategory(""); setStatus(""); setRegion(undefined); setQ(""); setText(""); });
  const filtering = !!(category || status || region || q);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="page page-wide">
      <h1>{category ? `${CATEGORY_SHORT[category as Category]} 정책` : "전체 정책"}</h1>
      <form role="search" className="flex gap-2" onSubmit={(e) => { e.preventDefault(); change(() => setQ(text.trim())); }}>
        <label htmlFor="q" className="sr-only">정책 검색어</label>
        <input id="q" className="field" type="search" maxLength={40} value={text} placeholder="정책 이름이나 지원 내용"
          autoComplete="off" onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn flex-none">검색</button>
      </form>
      <Fold title="분야·지역·모집 상태 필터">
        <label className="flex flex-col gap-1 font-bold">
          분야
          <select className="field font-normal" value={category} onChange={(e) => change(() => setCategory(e.target.value))}>
            <option value="">전체</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_SHORT[c]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-bold">
          모집 상태
          <select className="field font-normal" value={status} onChange={(e) => change(() => setStatus(e.target.value))}>
            <option value="">전체</option>
            <option value="open">모집 중</option>
            <option value="always">상시</option>
            <option value="upcoming">모집 예정</option>
            <option value="closed">마감</option>
            <option value="unknown">모집 여부 확인</option>
          </select>
        </label>
        <RegionSelect regions={regions} label="지역" value={region} onChange={(v) => change(() => setRegion(v))} />
      </Fold>
      <Link className="btn btn-secondary" href="/find">내 조건 확인하기</Link>

      {error ? (
        <ApiErrorBox error={error} onRetry={retry} />
      ) : !data || loading ? (
        <Loading message="정책을 불러오고 있어요" />
      ) : data.total === 0 ? (
        <StateBox title="조건에 맞는 예시 정책이 없어요">
          <p>예시 데이터 기준일 {data.dataAsOf ?? "확인 불가"}. 실제 정책이 없다는 뜻은 아니에요.</p>
          {filtering && <button type="button" className="btn" onClick={clear}>검색·필터 지우기</button>}
        </StateBox>
      ) : (
        <>
          <p role="status" className="hint">{data.total}건 · 예시 데이터 기준일 {data.dataAsOf}</p>
          {data.partial && <p className="hint">일부 정보를 불러오지 못해 전체가 아닐 수 있어요.</p>}
          <h2 className="sr-only">정책 목록</h2>
          <ul className="cards">
            {data.items.map((i) => (
              <li key={i.id}>
                <BrowseCard id={i.id} title={i.title} category={i.categoryPrimary} benefitText={i.benefitText} recruit={i.recruit} />
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="flex items-center justify-center gap-3" aria-label="페이지">
              <button type="button" className="pill" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
              <span>{page} / {pages}</span>
              <button type="button" className="pill" disabled={page >= pages} onClick={() => setPage(page + 1)}>다음</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
