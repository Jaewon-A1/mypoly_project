// AD-04 개별 조건 검수와 수정. 승인은 근거와 원문 대조 확인이 있어야 한다.
import { notFound } from "next/navigation";
import { quotedIn } from "../../../../../../src/domain/text.ts";
import { policyDetail } from "../../../../../server/repository.ts";
import { ActionForm } from "../../../../ActionForm.tsx";
import { ConditionValue } from "../../../../ConditionValue.tsx";
import { EvidenceEditor } from "../../../../EvidenceEditor.tsx";
import { CONSTRAINT, KIND, LevelBadge, REVIEW_RESULT, valueText, when } from "../../../../ui.tsx";
import { Original } from "../../parts.tsx";

export const dynamic = "force-dynamic";

export default async function Condition({ params }: { params: Promise<{ id: string; conditionId: string }> }) {
  const { id, conditionId } = await params;
  const detail = await policyDetail(id);
  const shown = detail?.draft?.content ?? detail?.current;
  const condition = shown?.conditions.find((c) => c.condition_id === decodeURIComponent(conditionId));
  if (!detail || !shown || !condition) notFound();
  const { draft } = detail;
  const evidence = shown.evidence.filter((e) => e.node_id === condition.node_id).sort((a, b) => a.position - b.position);
  const found = Boolean(evidence.length && evidence.every((e) => quotedIn(detail.original?.[e.source_field], e.quote)));
  const review = detail.reviews.find((r) => r.conditionId === condition.condition_id);
  const ref = draft && { draftId: draft.id, version: draft.version };
  const key = draft ? `${draft.id}-${draft.version}` : "none";

  return (
    <>
      <h1>개별 조건 검수: {KIND[condition.kind!] ?? condition.kind}</h1>
      <p className="sub">
        {shown.policy.title} · <a href={`/policies/${id}`}>비교 화면으로</a><br />
        <LevelBadge level={condition.verification_level} /> {condition.role === "exclusion" ? "제외 대상" : "신청 자격"} · {CONSTRAINT[condition.constraint_state!]}
        {draft && <> · 초안 버전 {draft.version} (공개본 개정 {draft.baseRevision} 기준)</>}<br />
        지금 값: <b>{valueText(condition, detail.regions)}</b>
      </p>
      {draft?.sourceStale && <div className="card alert" role="alert"><span className="b err">✕ 원문이 바뀌었어요</span> 이 초안에서는 승인할 수 없어요. 비교 화면에서 버리고 새로 만들어 주세요.</div>}
      {!draft && <div className="card"><p>초안이 없어 검수하거나 고칠 수 없어요. <a href={`/policies/${id}`}>비교 화면에서 초안을 만들어 주세요.</a></p></div>}

      <div className="two">
        <div>
          <Original original={detail.original} quotes={evidence.map((e) => e.quote)} />
          <section className="card" aria-labelledby="evidence">
            <h2 id="evidence">이 조건의 근거</h2>
            {evidence.length === 0 ? <p><span className="b warn">! 원문 근거 없음</span> 근거를 연결하기 전에는 승인할 수 없어요.</p>
              : <ul>{evidence.map((e) => <li key={e.position}>[{e.source_field}] “{e.quote}”</li>)}</ul>}
            <p>{found ? <span className="b ok">✓ 인용문이 원문에 있음</span> : <span className="b warn">! 인용문을 원문에서 확인할 수 없음</span>}</p>
            <p className="sub">자동 검사 통과는 승인이 아니에요. 뜻이 맞는지는 직접 확인해 주세요.</p>
            {review && <p>마지막 검수: <b>{REVIEW_RESULT[review.result]}</b> · {review.reviewer} · {when(review.at)} · 대상 개정 {review.baseRevision}{review.reason && <> · {review.reason}</>}</p>}
          </section>
        </div>

        <div>
          {draft && ref && (
            <>
              <section className="card" aria-labelledby="result">
                <h2 id="result">검수 결과</h2>
                <ActionForm label="검수 결과" action={{ type: "reviewCondition", ...ref, conditionId: condition.condition_id }} submit="검수 결과 저장" tone="primary" version={key} done="검수 결과를 기록했어요.">
                  {Object.entries(REVIEW_RESULT).map(([value, text]) => (
                    <label key={value} className="check"><input type="radio" name="result" value={value} defaultChecked={value === "needs_check"} /> {text}{value === "approved" && " (L4)"}</label>
                  ))}
                  <label className="check"><input type="checkbox" name="sourceConfirmed" /> 원문과 조건의 값·뜻이 일치하는지 직접 대조했어요.</label>
                  <label>사유 (승인이 아니면 필수, 개인정보를 적지 않아요)<textarea name="reason" rows={2} /></label>
                </ActionForm>
              </section>
              <section className="card" aria-labelledby="value">
                <h2 id="value">조건 수정</h2>
                <ActionForm label="조건 수정" action={{ type: "save", policyId: id, ...ref }} submit="초안에 수정 저장" version={key} done="초안에 저장했어요. 고친 조건은 다시 승인해야 해요.">
                  <input type="hidden" name="condition.conditionId" value={condition.condition_id!} />
                  <ConditionValue prefix="condition" kind={condition.kind!} state={condition.constraint_state!} value={condition.value} regions={detail.regions} />
                  <label>조건 설명<textarea name="condition.originalText" rows={2} defaultValue={condition.original_text ?? ""} /></label>
                  <EvidenceEditor name="condition.evidence" initial={evidence.map((e) => ({ sourceField: e.source_field, quote: e.quote }))} original={detail.original} />
                </ActionForm>
                <p className="sub">저장해도 공개본은 바뀌지 않아요. ‘정보 없음’은 제한이 없다는 뜻이 아니에요.</p>
              </section>
            </>
          )}
        </div>
      </div>
    </>
  );
}
