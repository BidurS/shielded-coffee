import { Coffee, ExternalLink } from 'lucide-react';
import type { MouseEvent, Ref } from 'react';
import { ANOMAPAY_SIGN_IN } from '@shared/anomapay';
import { useDisclosure } from '@/lib/disclosure';
import { groupAmount } from '@/lib/coffee';
import { useT } from '@/i18n/context';
import { Trans } from '@/i18n/Trans';
import { Reveal } from './Disclosure';

/**
 * Pay: the one cobalt control on the page ("cobalt means money leaves here"). A plain link to the
 * official app's payment request, built by tipTarget from the same checked address the fingerprint
 * shows. Without a payable amount it stays in place, aria-disabled and without a link.
 */
export function PayButton({ href, amount, symbol, onPay, onDisabled, linkRef }: {
  href: string | null;
  amount: string;
  symbol: string;
  /** After the browser has opened the tab (or, in the preview, instead of it). */
  onPay: (e: MouseEvent<HTMLAnchorElement>) => void;
  onDisabled?: () => void;
  linkRef?: Ref<HTMLAnchorElement>;
}) {
  const t = useT();
  if (!href) {
    return (
      <a
        ref={linkRef}
        role="link"
        aria-disabled="true"
        tabIndex={0}
        onClick={(e) => {
          e.preventDefault();
          onDisabled?.();
        }}
        onKeyDown={(e) => e.key === 'Enter' && onDisabled?.()}
        className="cbtn cbtn-pay"
      >
        <Coffee aria-hidden className="size-[18px] shrink-0" /> {t('cof.p.payDisabled', { symbol })}
      </a>
    );
  }
  return (
    <a ref={linkRef} href={href} target="_blank" rel="noopener noreferrer" onClick={onPay} className="cbtn cbtn-pay">
      <Coffee aria-hidden className="size-[18px] shrink-0" />
      <span>{t('cof.p.pay', { amount: groupAmount(amount), symbol })}</span>
      <ExternalLink aria-hidden className="size-4 shrink-0 opacity-70" />
    </a>
  );
}

/**
 * "Not signed in to AnomaPay? Sign in first, then come back and tap Pay." anomapay.app forgets a
 * payment request when it has to ask for a sign-in, so a payer who signs in first keeps it. The link
 * is the app's root only (ANOMAPAY_SIGN_IN): never the address or the amount. Quiet on purpose, so it
 * never competes with the cobalt Pay. `inert` in the builder preview, like the preview's other links.
 */
export function SignInFirst({ k, inert, className }: { k: 'cof.p.signin' | 'cof.p.signinAnyway'; inert?: boolean; className?: string }) {
  return (
    <p className={className} data-coffee-signin>
      <Trans
        k={k}
        tags={{
          a: (c) => (
            <a
              href={inert ? undefined : ANOMAPAY_SIGN_IN}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={inert || undefined}
              onClick={(e) => inert && e.preventDefault()}
              className="clink inline-flex items-center gap-1"
            >
              {c}
              <ExternalLink aria-hidden className="size-3.5 shrink-0 opacity-70" />
            </a>
          ),
        }}
      />
    </p>
  );
}

/** What Pay does and needs, said before it is pressed. */
export function PayNeeds({ unreachable, checking, disabled, inert }: { unreachable?: boolean; checking?: boolean; disabled?: boolean; inert?: boolean }) {
  const t = useT();
  const d = useDisclosure();
  return (
    <div className="text-center text-[13px] leading-5 text-fg-2">
      <p>
        {disabled ? t('cof.p.enterAmount') : unreachable ? t('cof.p.unreachable') : checking ? t('cof.p.checking') : t('cof.p.payNeedsTab')}{' '}
        {t('cof.p.payNeedsAccount')}{' '}
        <button {...d.button} className="clink whitespace-nowrap">{t('cof.p.whatIs')}</button>
      </p>
      <Reveal {...d.panel} className="pt-2">
        <p className="mx-auto max-w-[44ch] rounded-lg bg-surface-2 px-3.5 py-3 text-left">{t('cof.p.whatIsBody')}</p>
      </Reveal>
      <SignInFirst k="cof.p.signin" inert={inert} className="mx-auto mt-1.5 max-w-[46ch]" />
    </div>
  );
}
