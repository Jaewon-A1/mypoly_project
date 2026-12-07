// 도움 안내 본문 (창과 /help 화면이 함께 쓴다). 고정 데이터만 보여준다.
import { CONTACTS } from "../shared/contacts.ts";
import { ContactList, SAFETY_NOTE } from "./Safety.tsx";

const EMERGENCY = ["119", "112"];

export function HelpContent() {
  return (
    <div className="flex flex-col gap-3">
      <p><strong>지금 다쳤거나 위험하면 설명할 필요 없이 바로 전화하세요.</strong></p>
      <ContactList contacts={CONTACTS.filter((c) => EMERGENCY.includes(c.tel))} />
      <p className="font-bold">이야기하거나 상담받고 싶을 때</p>
      <ContactList contacts={CONTACTS.filter((c) => !EMERGENCY.includes(c.tel))} />
      <p className="hint">{SAFETY_NOTE}</p>
      <p className="hint">
        2026-12-07에 공식 페이지를 확인했어요. “안내 원문 확인 중”인 번호는 이용 대상·운영 시간을 아직 확인하지 못했어요.
      </p>
    </div>
  );
}
