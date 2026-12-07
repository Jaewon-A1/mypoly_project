// 안전 안내. 고정 문구와 확인한 연락처만 보여주며 정책 카드를 섞지 않는다 (SC-08).
import { type Contact, contactsFor, type Help } from "../shared/contacts.ts";
import type { CrisisResult } from "../shared/privacy/crisis.ts";
import { Icon } from "./Icon.tsx";

export function ContactList({ contacts }: { contacts: Contact[] }) {
  return (
    <ul className="flex list-none flex-col gap-2 p-0">
      {contacts.map((c) => (
        <li key={c.tel}>
          <a className="pill w-full !justify-start !py-2" href={`tel:${c.tel}`}>
            <Icon name="phone" size={16} />
            <span>
              <strong>{c.tel}</strong> {c.name} · {c.purpose}
              {c.status === "verified" ? ` · ${c.hours}` : " · 안내 원문 확인 중"}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export const SAFETY_NOTE = "힘든 상황을 모두 알아채지는 못해요. 위험하다고 느끼면 바로 연락해 주세요.";

export function helpsFor(crisis: CrisisResult): Help[] {
  const helps = new Set<Help>(crisis.dangers);
  if (crisis.types.includes("immediate_safety") && helps.size === 0) helps.add("self_harm");
  if (crisis.types.includes("needs_context")) helps.add("self_harm");
  if (crisis.types.includes("livelihood")) helps.add("livelihood");
  if (crisis.types.includes("support")) helps.add("support");
  return [...helps];
}

/** 생계 위기·마음 돌봄처럼 흐름을 막지 않는 안내. 함께 나오면 둘 다 보여준다. */
export function HelpNotices({ crisis }: { crisis: CrisisResult }) {
  const boxes: { key: Help; text: string }[] = [];
  if (crisis.types.includes("immediate_safety")) {
    boxes.push({ key: crisis.dangers[0] ?? "self_harm", text: "지금 많이 힘드시다면 먼저 이곳에 연락해 주세요." });
  }
  if (crisis.types.includes("livelihood")) {
    boxes.push({ key: "livelihood", text: "당장 지낼 곳이나 생활비가 급하다면 129나 사는 곳의 행정복지센터에 먼저 알려 주세요." });
  }
  if (crisis.types.includes("support")) boxes.push({ key: "support", text: "혼자 감당하기 어려울 때 이야기할 수 있는 곳이 있어요." });
  return boxes.map((b) => (
    <section key={b.key} className="card" aria-label="도움 안내" data-help={b.key}>
      <p><strong>{b.text}</strong></p>
      <ContactList contacts={contactsFor([b.key])} />
    </section>
  ));
}
