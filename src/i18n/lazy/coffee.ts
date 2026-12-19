/**
 * Shielded Coffee text kept in the coffee pages' own chunk instead of the entry chunk; see ../lazy.ts.
 * Glossary as in shared/i18n/glossary.ts (Pay Address kept in English).
 */
import type { LazyTable } from '../lazy';

const en = {
  'cof.ens.badge': "Address from {name}'s ENS record",
  'cof.ens.badgeWhy': "Only the owner of {name} can set this record. It shows which Pay Address the name points to; it doesn't prove who the person is. Compare the fingerprint as always.",
  'cof.b.roundHint': 'Round amounts like 1, 3 or 5 blend in with other payments; odd amounts are easier to match to your page.',
} as const;

export const coffeeMessages: LazyTable<typeof en> = {
  en,
  zh: {
    'cof.ens.badge': '地址来自 {name} 的 ENS 记录',
    'cof.ens.badgeWhy': '只有 {name} 的所有者才能设置这条记录。它说明这个名称指向哪个 Pay Address，但不能证明对方是谁。请照常核对地址指纹。',
    'cof.b.roundHint': '1、3、5 这样的整数金额更容易混在其他付款中；不常见的金额更容易被对应到你的页面。',
  },
  ko: {
    'cof.ens.badge': '{name}의 ENS 레코드에서 가져온 주소',
    'cof.ens.badgeWhy': '이 레코드는 {name}의 소유자만 설정할 수 있습니다. 이 이름이 어떤 Pay Address를 가리키는지 보여 줄 뿐, 그 사람이 누구인지 증명하지는 않습니다. 평소처럼 주소 지문을 비교하세요.',
    'cof.b.roundHint': '1, 3, 5 같은 딱 떨어지는 금액은 다른 결제와 섞여 눈에 띄지 않고, 특이한 금액은 내 페이지와 연결하기 쉽습니다.',
  },
  vi: {
    'cof.ens.badge': 'Địa chỉ lấy từ bản ghi ENS của {name}',
    'cof.ens.badgeWhy': 'Chỉ chủ sở hữu {name} mới đặt được bản ghi này. Nó cho biết tên này trỏ tới Pay Address nào; nó không chứng minh người đó là ai. Hãy so dấu vân tay địa chỉ như mọi khi.',
    'cof.b.roundHint': 'Số tiền tròn như 1, 3 hoặc 5 dễ lẫn vào các khoản thanh toán khác; số tiền lẻ dễ bị đối chiếu với trang của bạn hơn.',
  },
};
