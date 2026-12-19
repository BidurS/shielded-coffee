/**
 * Pay with your wallet (beta): text added since the panel's first release, kept in the panel's own
 * chunk (CoffeeWalletPay) instead of the entry chunk; see ../lazy.ts. Glossary as in
 * shared/i18n/glossary.ts: tip 打赏 / 후원 / tip, fingerprint 地址指纹 / 주소 지문 / dấu vân tay địa chỉ.
 */
import type { LazyTable } from '../lazy';

const en = {
  'cof.wp.resumeFor': 'A tip to {name} ({head}…{tail}) from this browser is still in progress. To avoid paying twice, follow it instead of starting another.',
  'cof.wp.waitFor': 'A tip to {name} ({head}…{tail}) from this browser is still in progress: its wallet signature stays valid until {time}. To avoid paying twice, no new one is asked for until then.',
  'cof.wp.lockedFor': 'A tip to {name} ({head}…{tail}) from this browser (perhaps in another tab) is still in progress. To avoid paying twice, no new signature is asked for.',
  'cof.wp.gas': 'You need a little {gas} for gas (the approval and nothing else).',
  'cof.wp.phone': "On a phone, open this link inside your wallet app's browser (MetaMask, Trust, Rabby…), or use AnomaPay above.",
  'cof.wp.pickTitle': 'Choose a wallet',
  'cof.wp.pickLead': 'More than one browser wallet is installed. Pick the one to pay from.',
  'cof.wp.otherWallet': 'Pay from another wallet',
  'cof.wp.step.addChain': 'Your wallet asks to add {chain}. Check the details it shows, then approve to continue.',
  'cof.wp.gnomaTx': 'View on Gnoma Explorer',
} as const;

export const walletPayMessages: LazyTable<typeof en> = {
  en,
  zh: {
    'cof.wp.resumeFor': '此浏览器中一笔给 {name}（{head}…{tail}）的打赏仍在处理中。为避免重复付款，请跟进这一笔，不要重新发起。',
    'cof.wp.waitFor': '此浏览器中一笔给 {name}（{head}…{tail}）的打赏仍在处理中：它的钱包签名在 {time} 之前有效。为避免重复付款，在此之前不会请求新的签名。',
    'cof.wp.lockedFor': '此浏览器（可能在另一个标签页）中一笔给 {name}（{head}…{tail}）的打赏仍在处理中。为避免重复付款，不会请求新的签名。',
    'cof.wp.gas': '你需要少量 {gas} 支付 gas 费（只用于授权，别无他用）。',
    'cof.wp.phone': '在手机上，请在钱包应用的内置浏览器中打开此链接（MetaMask、Trust、Rabby…），或使用上方的 AnomaPay。',
    'cof.wp.pickTitle': '选择钱包',
    'cof.wp.pickLead': '检测到多个浏览器钱包。请选择用来付款的那一个。',
    'cof.wp.otherWallet': '改用其他钱包付款',
    'cof.wp.step.addChain': '你的钱包请求添加 {chain}。请核对钱包显示的信息，然后批准以继续。',
    'cof.wp.gnomaTx': '在 Gnoma Explorer 中查看',
  },
  ko: {
    'cof.wp.resumeFor': '이 브라우저에서 보낸 {name}({head}…{tail}) 님에 대한 후원이 아직 처리 중입니다. 두 번 결제하지 않도록 새로 시작하지 말고 진행 상황을 확인하세요.',
    'cof.wp.waitFor': '이 브라우저에서 보낸 {name}({head}…{tail}) 님에 대한 후원이 아직 처리 중입니다. 그 지갑 서명은 {time}까지 유효합니다. 두 번 결제하지 않도록 그때까지 새 서명을 요청하지 않습니다.',
    'cof.wp.lockedFor': '이 브라우저(다른 탭일 수 있음)에서 보낸 {name}({head}…{tail}) 님에 대한 후원이 아직 처리 중입니다. 두 번 결제하지 않도록 새 서명을 요청하지 않습니다.',
    'cof.wp.gas': '가스비로 쓸 {gas}가 조금 필요합니다(승인에만 쓰이고 다른 데는 쓰이지 않습니다).',
    'cof.wp.phone': '휴대폰에서는 지갑 앱의 내장 브라우저(MetaMask, Trust, Rabby…)에서 이 링크를 열거나, 위의 AnomaPay를 이용하세요.',
    'cof.wp.pickTitle': '지갑 선택',
    'cof.wp.pickLead': '브라우저 지갑이 여러 개 설치되어 있습니다. 결제에 쓸 지갑을 고르세요.',
    'cof.wp.otherWallet': '다른 지갑으로 결제',
    'cof.wp.step.addChain': '지갑이 {chain} 추가를 요청합니다. 지갑에 표시된 내용을 확인한 뒤 승인하면 계속됩니다.',
    'cof.wp.gnomaTx': 'Gnoma Explorer에서 보기',
  },
  vi: {
    'cof.wp.resumeFor': 'Một lần tip cho {name} ({head}…{tail}) từ trình duyệt này vẫn đang được xử lý. Để tránh trả hai lần, hãy theo dõi nó thay vì bắt đầu lần mới.',
    'cof.wp.waitFor': 'Một lần tip cho {name} ({head}…{tail}) từ trình duyệt này vẫn đang được xử lý: chữ ký ví của nó còn hiệu lực đến {time}. Để tránh trả hai lần, trang sẽ không xin chữ ký mới cho đến lúc đó.',
    'cof.wp.lockedFor': 'Một lần tip cho {name} ({head}…{tail}) từ trình duyệt này (có thể ở tab khác) vẫn đang được xử lý. Để tránh trả hai lần, trang sẽ không xin chữ ký mới.',
    'cof.wp.gas': 'Bạn cần một ít {gas} để trả phí gas (chỉ cho bước phê duyệt, không gì khác).',
    'cof.wp.phone': 'Trên điện thoại, hãy mở liên kết này trong trình duyệt của ứng dụng ví (MetaMask, Trust, Rabby…), hoặc dùng AnomaPay ở trên.',
    'cof.wp.pickTitle': 'Chọn ví',
    'cof.wp.pickLead': 'Trình duyệt có nhiều hơn một ví. Hãy chọn ví bạn muốn dùng để trả.',
    'cof.wp.otherWallet': 'Trả bằng ví khác',
    'cof.wp.step.addChain': 'Ví của bạn đề nghị thêm {chain}. Hãy kiểm tra thông tin ví hiển thị, rồi phê duyệt để tiếp tục.',
    'cof.wp.gnomaTx': 'Xem trên Gnoma Explorer',
  },
};
