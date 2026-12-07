// SC-11 서비스 소개 (AC-01-7).
import type { Metadata } from "next";

export const metadata: Metadata = { title: "서비스 소개" };

export default function About() {
  return (
    <div className="page page-detail">
      <h1>서비스 소개</h1>
      <p>몰라서 놓치는 정책이 없도록, 내 상황에 맞는 청년 정책을 함께 찾아요.</p>
      <section className="card">
        <h2>지금은 체험판이에요</h2>
        <p>화면에 보이는 정책·기관·금액·지역 목록·기준 중위소득은 모두 지어낸 예시예요. 실제로 신청할 수 없어요.</p>
        <p>실제 출처는 이용 권한이 확인된 뒤에 연결해요. 지금 연결된 실제 출처는 없어요.</p>
      </section>
      <section className="card">
        <h2>추천 방식</h2>
        <p>신청 자격은 정해진 규칙으로 비교해요. 확인할 수 없는 조건은 “추가 확인 필요”로 남겨요.</p>
        <p>관심 분야는 보여주는 순서에만 쓰고 자격에는 영향을 주지 않아요. AI 상담은 가상 분석기로 체험하는 단계이며 실제 AI를 연결하지 않았어요.</p>
      </section>
      <section className="card">
        <h2>글꼴</h2>
        <p>Pretendard (SIL Open Font License 1.1)</p>
        <a className="text-link" href="/licenses/pretendard-OFL.txt">라이선스 원문</a>
      </section>
      <section className="card">
        <h2>알려 드려요</h2>
        <p>
          마이폴리는 공식 정책 정보를 바탕으로 맞춤형 정책을 안내하는 독립 서비스입니다. 정부·지자체의 공식 서비스가 아니며,
          최종 신청 자격과 세부 사항은 해당 정책의 운영기관에서 확인해 주세요.
        </p>
      </section>
    </div>
  );
}
