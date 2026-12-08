"use client";

export default function Error({ reset }: { error: unknown; reset: () => void }) {
  // 오류 내용에는 접속 정보가 있을 수 있어 보여주지 않는다.
  return (
    <div className="card alert" role="alert">
      <h1>정보를 불러오지 못했어요</h1>
      <p>DB에 연결할 수 없을 수 있어요. <code>npm run db:start</code> 후 검수 앱을 다시 시작해 주세요. 가상 데이터로 대신 보여주지 않아요.</p>
      <button type="button" onClick={reset}>다시 시도</button>
    </div>
  );
}
