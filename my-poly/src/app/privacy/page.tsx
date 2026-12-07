// SC-10 개인정보 안내. 법적 검토 전 초안이며 공개하지 않는다 (UC-10-2).
import type { Metadata } from "next";

export const metadata: Metadata = { title: "개인정보 안내" };

export default function Privacy() {
  return (
    <div className="page page-detail">
      <h1>개인정보 안내</h1>
      <p className="badge badge-check self-start">검토 전 초안</p>
      <section className="card">
        <h2>무엇을 받나요</h2>
        <p>나이, 거주 지역, 취업 상태처럼 정책 조건을 비교할 항목만 받아요. 이름·연락처·주민등록번호는 묻지 않아요.</p>
        <p>체험판이므로 실제 내 정보 대신 가상의 값을 넣어 보세요.</p>
      </section>
      <section className="card">
        <h2>어디에 쓰고 어떻게 지워지나요</h2>
        <p>입력값은 조건을 비교할 때 서비스 서버로 보내며, 서버에 저장하거나 기록에 남기지 않아요.</p>
        <p>브라우저에서는 이 화면의 메모리에만 있어요. 새로고침하거나 창을 닫으면 사라지고, 저장소·쿠키·주소에 넣지 않아요.</p>
        <p>일부 정책은 장애 여부 같은 민감한 정보를 물을 수 있어요. 왜 필요한지 알려 드리며 답하지 않아도 돼요.</p>
      </section>
      <section className="card">
        <h2>외부로 보내나요</h2>
        <p>지금은 외부 AI, 분석 도구, 광고 도구에 아무것도 보내지 않아요.</p>
        <p>AI 상담은 아직 공개하지 않았어요. 내부 체험 환경에서는, 상담에 쓴 글을 동의한 뒤에 민감한 문장을 빼고 전화번호 등을 가려 마이폴리 서버의 가상 분석기로만 보내요. 원문은 보내지 않아요.</p>
        <p>걸러내기는 완전하지 않아요. 실제 AI를 연결할 때는 다시 안내하고 동의를 받아요.</p>
      </section>
    </div>
  );
}
