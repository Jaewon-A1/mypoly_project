// 구조화 작업의 결과 (읽기 전용). 검증을 통과했다는 것은 뜻이 맞다거나 빠짐이 없다는 뜻이 아니다.
import type { Structuring } from "../../../server/repository.ts";
import { when } from "../../ui.tsx";

const STATUS: Record<string, string> = { running: "처리 중", drafted: "검수 대기 초안 생성", waiting_review: "사람의 초안을 기다리는 중", failed: "실패" };

export function StructuringPanel({ job }: { job: Structuring }) {
  const missing = job.warnings.filter((w) => w.code === "possibly_missing");
  const others = job.warnings.filter((w) => w.code !== "possibly_missing");
  return (
    <section className="card" aria-labelledby="structuring">
      <h2 id="structuring">자동 구조화 결과</h2>
      <p>
        <span className={`b ${job.status === "failed" ? "err" : "info"}`}>{STATUS[job.status] ?? job.status}</span> {when(job.at)} · 제공자 {job.provider} · {job.model} · {job.promptVersion}
        {job.error && <> · 오류 {job.error}</>}
      </p>
      {job.provider.startsWith("mock") && <p><span className="b warn">! 규칙 추출기(Mock)</span> AI 모델의 결과가 아니에요.</p>}
      <p>자동 검사를 통과해도 L4가 아니에요. 뜻이 맞는지, 빠진 조건이 없는지는 원문과 직접 대조해 주세요.</p>
      {job.suspicious.length > 0 && <><h3>지시문으로 의심되는 문장 (근거에서 제외)</h3><ul>{job.suspicious.map((s) => <li key={s}>{s}</li>)}</ul></>}
      {missing.length > 0 && <><h3>누락 위험 {missing.length}건 (확인 필요 조건으로 남김)</h3><ul>{missing.map((w, i) => <li key={i}>[{w.field}] {w.quote}</li>)}</ul></>}
      {job.rejected.length > 0 && <><h3>버린 조건 {job.rejected.length}건</h3><ul>{job.rejected.map((r, i) => <li key={i}>{r.detail}{r.quote && <>: “{r.quote}”</>}</li>)}</ul></>}
      {others.length > 0 && <><h3>그 밖의 확인 사항</h3><ul>{others.map((w, i) => <li key={i}>{w.detail}</li>)}</ul></>}
    </section>
  );
}
