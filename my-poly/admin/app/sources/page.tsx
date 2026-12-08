// AD-06 출처 이용 권한. 보기 전용이다. 검수 계정에는 바꿀 DB 권한이 없다.
import { PERMISSIONS } from "../../../src/domain/model/source.ts";
import { listSources } from "../../server/repository.ts";
import { PERMISSION } from "../ui.tsx";

export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = {
  allowed: ["ok", "✓ 허용"], forbidden: ["err", "✕ 불허·철회"], conflicting: ["warn", "! 충돌"], unconfirmed: ["off", "? 미확인"],
};

export default async function Sources() {
  const sources = await listSources();
  return (
    <>
      <h1>출처 이용 권한 현황</h1>
      <p className="sub">보기 전용이에요. 모두 <b>가상 출처</b>이며 실제 기관의 허락을 뜻하지 않아요. 외부 권한 원장(KI-56)은 아직 운영하지 않아요.</p>
      <div className="card scroll">
        <table>
          <thead><tr><th>출처</th><th>정책</th>{PERMISSIONS.map((p) => <th key={p}>{PERMISSION[p]}</th>)}<th>공개 가능</th><th>근거·확인일</th></tr></thead>
          <tbody>{sources.map((s) => (
            <tr key={s.id}>
              <td>{s.id}<br />{s.name}{!s.enabled && <><br /><span className="b off">꺼짐</span></>}</td>
              <td>{s.policies}</td>
              {s.permissions.map((x) => {
                const [tone, text] = STATUS[x.status]!;
                return <td key={x.permission} className="nowrap"><span className={`b ${tone}`}>{text}</span></td>;
              })}
              <td className="nowrap">{s.publishable ? <span className="b ok">✓ 가능</span> : <span className="b err">✕ 불가</span>}</td>
              <td>{s.permissions.filter((x) => x.evidence).length}개 항목에 근거 기록<br />{s.permissions.map((x) => x.checkedAt).filter(Boolean).sort().at(-1) ?? "확인일 없음"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
