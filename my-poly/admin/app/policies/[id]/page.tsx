// AD-03 원문·구조화 비교, 초안 편집, 전체 검수, 게시 승인, 공개 보류·중단.
import { notFound } from "next/navigation";
import { policyDetail } from "../../../server/repository.ts";
import { CHECKLIST } from "../../../checklist.ts";
import { ActionForm } from "../../ActionForm.tsx";
import { ConditionValue } from "../../ConditionValue.tsx";
import { EvidenceEditor } from "../../EvidenceEditor.tsx";
import { DraftBadge, KIND, LevelBadge, PERIOD, PERMISSION, PublishBadge, when } from "../../ui.tsx";
import { Conditions, Differences, differences, Original } from "./parts.tsx";
import { Structure } from "./Structure.tsx";
import { StructuringPanel } from "./Structuring.tsx";

export const dynamic = "force-dynamic";

export default async function Policy({ params }: { params: Promise<{ id: string }> }) {
  const detail = await policyDetail((await params).id);
  if (!detail) notFound();
  const { id, current, draft, revision, source } = detail;
  const shown = draft?.content ?? current;
  const p = shown.policy;
  const publishState = current.policy.publish_state;
  const leaves = shown.conditions.filter((c) => c.node_type === "condition");
  const unconfirmed = leaves.filter((c) => c.verification_level! < 4);
  const ref = draft && { draftId: draft.id, version: draft.version };
  const key = draft ? `${draft.id}-${draft.version}-${draft.state}` : `none-${revision}`;
  const changes = draft ? differences(current, draft.content, detail.regions) : [];
  // 진행률: 이 초안에서 검수 결과를 남겼거나 L4인 조건
  const reviewedIds = new Set(detail.reviews.map((r) => r.conditionId));
  const checked = leaves.filter((c) => c.verification_level === 4 || reviewedIds.has(c.condition_id!)).length;
  const latest = detail.sourceChanges[0];
  const visible = publishState === "published" && source.publishable;
  const blocked = !source.publishable;

  return (
    <>
      <h1>{p.title}</h1>
      <p className="sub">
        {source.id} ({source.name}) · 공식 링크: <a href={p.source_url} target="_blank" rel="noopener noreferrer">{p.source_url}</a> (가상 주소)<br />
        초안: <DraftBadge state={draft?.state ?? null} /> · 공개본: <PublishBadge state={publishState} visible={visible} /> · 공개본 개정 번호 {revision}
        {draft && <> · 초안 버전 {draft.version}</>} · <a href={`/policies/${id}/history`}>검수·변경 이력</a>
      </p>

      {draft?.stale && (
        <div className="card alert" role="alert">
          <span className="b err">✕ 낡은 초안</span> 초안을 만든 뒤 공개본이 바뀌었어요(초안 기준 {draft.baseRevision}, 지금 {revision}). 게시할 수 없으니 버리고 새로 만들어 주세요.
        </div>
      )}
      {draft?.sourceStale && (
        <div className="card alert" role="alert">
          <span className="b err">✕ 원문이 바뀌었어요</span> 이 초안은 이전 원문을 보고 만든 것이라 승인·검수 완료·게시를 할 수 없어요. 버리고 새로 만들어 다시 검수해 주세요.
        </div>
      )}
      {latest && p.review_status === "needs_rereview" && (
        <div className="card alert">
          <span className="b warn">! 재검수 필요</span> {when(latest.at)} 원문 변경: {latest.fields.join(", ")}
          {latest.invalid.length > 0 && <> · 근거가 사라진 조건 {latest.invalid.join(", ")}</>}
          {latest.held && <> · 안전을 위해 공개를 보류했어요</>}
        </div>
      )}
      {!draft && (
        <div className="card">
          <p>지금 보는 것은 공개본이에요. 고치거나 검수하려면 초안을 만들어요. 게시를 승인하기 전에는 사용자에게 보이는 내용이 바뀌지 않아요.</p>
          <ActionForm label="초안 만들기" action={{ type: "start", policyId: id, revision }} submit="초안 만들기" tone="primary" done="초안을 만들었어요." />
        </div>
      )}

      {detail.structuring && <StructuringPanel job={detail.structuring} />}

      <div className="two">
        <Original original={detail.original} quotes={shown.evidence.map((e) => e.quote)} />
        <section className="card" aria-labelledby="structured">
          <h2 id="structured">구조화 결과 {draft ? "(초안)" : "(공개본)"}</h2>
          <dl>
            <dt>지원 내용</dt><dd>{p.benefit_text ?? "확인되지 않았어요"}</dd>
            <dt>신청 기간</dt><dd>{PERIOD[p.apply_period_type]}{(p.apply_start || p.apply_end) && ` · ${p.apply_start ?? "시작일 미확인"} ~ ${p.apply_end ?? "마감일 미확인"}`}</dd>
            <dt>신청 방법</dt><dd>{p.apply_method ?? "확인되지 않았어요"}</dd>
          </dl>
          <p>조건 <b>{leaves.length}</b>개 · 승인(L4) {leaves.length - unconfirmed.length}개 · 확인 안 됨 {unconfirmed.length}개</p>
          {draft && leaves.length > 0 && (
            <label>검수 진행률 {checked}/{leaves.length}<progress value={checked} max={leaves.length} style={{ width: "100%" }} /></label>
          )}
          <Conditions content={shown} policyId={id} regions={detail.regions} original={detail.original}
            tools={ref ? (node) => <Structure node={node} content={shown} base={{ policyId: id, ...ref }} version={key} /> : undefined} />
        </section>
      </div>

      {draft && ref && (
        <>
          <div className="two">
            <section className="card" aria-labelledby="edit">
              <h2 id="edit">기본 정보 수정</h2>
              <ActionForm label="기본 정보 수정" action={{ type: "save", policyId: id, ...ref }} submit="초안에 저장" version={key} done="초안에 저장했어요. 공개본은 그대로예요.">
                <label>정책명<input name="fields.title" defaultValue={p.title} required /></label>
                <label>요약<textarea name="fields.summary" rows={2} defaultValue={p.summary ?? ""} /></label>
                <label>지원 내용<textarea name="fields.benefitText" rows={2} defaultValue={p.benefit_text ?? ""} /></label>
                <label>신청 방법<textarea name="fields.applyMethod" rows={2} defaultValue={p.apply_method ?? ""} /></label>
                <label>신청 기간 종류
                  <select name="fields.periodType" defaultValue={p.apply_period_type}>
                    {Object.entries(PERIOD).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
                <label>시작일<input type="date" name="fields.start" defaultValue={p.apply_start ?? ""} /></label>
                <label>마감일<input type="date" name="fields.end" defaultValue={p.apply_end ?? ""} /></label>
              </ActionForm>
            </section>
            <section className="card" aria-labelledby="add">
              <h2 id="add">빠진 조건 추가</h2>
              <ActionForm label="조건 추가" action={{ type: "save", policyId: id, ...ref }} submit="조건 추가" version={key} done="조건을 추가했어요. 승인 전이라 확정된 조건이 아니에요.">
                <label>구분<select name="added.role"><option value="required">신청 자격</option><option value="exclusion">제외 대상</option></select></label>
                <ConditionValue prefix="added" kind="age" state="text_only" value={null} regions={detail.regions} selectKind />
                <label>조건 설명<input name="added.originalText" /></label>
                <EvidenceEditor name="added.evidence" initial={[]} original={detail.original} />
              </ActionForm>
            </section>
          </div>

          <section className="card scroll" aria-labelledby="diff">
            <h2 id="diff">공개본과 초안의 차이 ({changes.length}건)</h2>
            <Differences changes={changes} />
          </section>

          <div className="two">
            <section className="card" aria-labelledby="review">
              <h2 id="review">전체 검수</h2>
              <p>확인하지 않은 조건 <b>{unconfirmed.length}</b>건 / 전체 {leaves.length}건</p>
              {unconfirmed.length > 0 && <ul>{unconfirmed.map((c) => <li key={c.node_id}>{KIND[c.kind!]} <LevelBadge level={c.verification_level} /></li>)}</ul>}
              {draft.state === "draft" && <ActionForm label="검수 요청" action={{ type: "submit", ...ref }} submit="검수 요청" tone="primary" done="검수를 요청했어요." />}
              {draft.state === "submitted" && (
                <>
                  <ActionForm label="전체 검수 완료" action={{ type: "completeReview", ...ref, unconfirmed: unconfirmed.length }} submit="전체 검수 완료" tone="primary" version={key} done="전체 검수를 마쳤어요. 아직 게시되지 않았어요.">
                    <h3>확인 항목 (모두 필요, 해당 없으면 확인 후 표시)</h3>
                    {Object.entries(CHECKLIST).map(([k, text]) => (
                      <label key={k} className="check"><input type="checkbox" name={`checklist.${k}`} required /> {text}</label>
                    ))}
                    <label className="check"><input type="checkbox" name="confirm" required /> 원문과 공개할 내용을 대조했고, 확인하지 않은 조건 {unconfirmed.length}건과 불확실한 점을 확인했어요.</label>
                    <label className="check"><input type="checkbox" name="complete" disabled={unconfirmed.length > 0} /> 빠진 조건이 없고 모든 조건이 L4예요 (전체 조건 확정)</label>
                  </ActionForm>
                  <h3>반려</h3>
                  <ActionForm label="초안으로 반려" action={{ type: "returnDraft", ...ref }} submit="초안으로 반려" version={key} done="초안으로 되돌렸어요.">
                    <label>반려 사유 (개인정보를 적지 않아요)<textarea name="reason" rows={2} required /></label>
                  </ActionForm>
                </>
              )}
              {draft.state === "reviewed" && <p><span className="b ok">✓ 전체 검수 완료</span> 게시 승인은 따로 해야 해요.</p>}
            </section>

            <section className="card" aria-labelledby="publish">
              <h2 id="publish">게시 승인</h2>
              <dl>
                <dt>전체 검수</dt><dd>{draft.state === "reviewed" ? "완료" : "완료 전"}</dd>
                <dt>확인하지 않은 조건</dt><dd>{unconfirmed.length}건 (게시해도 확정된 사실로 안내하지 않아요)</dd>
                <dt>출처 이용 권한</dt><dd>{blocked ? <span className="b err">✕ 게시할 수 없는 출처</span> : <span className="b ok">✓ 수집·저장·가공·공개 허용 (가상)</span>}</dd>
                <dt>승인 대상</dt><dd>초안 버전 {draft.version} · 공개본 개정 번호 {revision}</dd>
                <dt>바뀌는 것</dt><dd>{publishState === "published" ? `공개본 교체 (차이 ${changes.length}건)` : "처음 공개하거나 다시 공개해요"}</dd>
              </dl>
              <ActionForm label="게시 승인" action={{ type: "approve", ...ref, revision }} submit="게시 승인" tone="primary" version={key}
                disabled={draft.state !== "reviewed" || draft.stale || draft.sourceStale || blocked} done="게시를 승인했어요.">
                <label className="check"><input type="checkbox" name="confirm" required /> 위 내용을 사용자에게 공개하는 것을 승인해요.</label>
              </ActionForm>
              <h3>초안 버리기</h3>
              <ActionForm label="초안 버리기" action={{ type: "discard", ...ref }} submit="초안 버리기" version={key} done="초안을 버렸어요.">
                <label className="check"><input type="checkbox" name="confirm" required /> 이 초안의 수정과 검수 결과를 버려요.</label>
              </ActionForm>
            </section>
          </div>
        </>
      )}

      <section className="card" aria-labelledby="stop">
        <h2 id="stop">공개본 내리기</h2>
        <p className="sub">초안 상태와 개정 번호에 관계없이 바로 적용돼요. 중단한 정책을 다시 공개하려면 새 초안의 검수와 게시 승인이 필요해요.</p>
        <p>권한: {source.permissions.map((x) => `${PERMISSION[x.permission]} ${x.status === "allowed" ? "허용" : x.status === "forbidden" ? "불허" : "미확인"}`).join(" · ")}</p>
        <div className="two">
          <ActionForm label="공개 보류" action={{ type: "stop", policyId: id, to: "held" }} submit="공개 보류" version={`${publishState}`} done="공개를 보류했어요." disabled={publishState !== "published"}>
            <label>사유 (선택)<input name="reason" /></label>
            <label className="check"><input type="checkbox" name="confirm" required /> 지금 사용자 화면에서 내려요.</label>
          </ActionForm>
          <ActionForm label="공개 중단" action={{ type: "stop", policyId: id, to: "withdrawn" }} submit="공개 중단" tone="danger" version={`${publishState}`} done="공개를 중단했어요." disabled={publishState === "withdrawn"}>
            <label>중단 사유 (필수)<input name="reason" required /></label>
            <label className="check"><input type="checkbox" name="confirm" required /> 잘못된 정보나 권한 문제로 중단해요.</label>
          </ActionForm>
        </div>
      </section>
    </>
  );
}
