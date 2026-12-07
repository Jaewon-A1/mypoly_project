"use client";

// 예상하지 못한 화면 오류. 오류 내용은 표시하거나 기록하지 않는다.
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="page" role="alert">
      <h1>화면을 보여주지 못했어요</h1>
      <button type="button" className="btn" onClick={reset}>다시 시도</button>
    </div>
  );
}
