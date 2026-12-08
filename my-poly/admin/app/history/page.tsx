import { recentHistory } from "../../server/repository.ts";
import { HistoryTable } from "./Table.tsx";

export const dynamic = "force-dynamic";

export default async function History() {
  return (
    <>
      <h1>검수·변경 이력</h1>
      <p className="sub">최근 100건. 기록은 추가만 되며 검수 역할은 고치거나 지울 수 없어요.</p>
      <HistoryTable entries={await recentHistory()} withPolicy />
    </>
  );
}
