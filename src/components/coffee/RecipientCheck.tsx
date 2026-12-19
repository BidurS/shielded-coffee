import { Eye, ShieldCheck } from 'lucide-react';
import { useRef } from 'react';
import { CopyControl, Fingerprint } from '@/components/ui';
import { selectText } from '@/lib/announce';
import { useDisclosure } from '@/lib/disclosure';
import { useT } from '@/i18n/context';
import { Reveal } from './Disclosure';

/**
 * The check that protects the payer, directly above Pay and never collapsed: AnomaPay's own screen
 * must show these first and last ten characters, and the creator's own profile is the reference
 * this page cannot change. The full address is one tap away.
 */
export function RecipientCheck({ name, head, tail, address }: { name: string; head: string; tail: string; address: string }) {
  const t = useT();
  const why = useDisclosure();
  const full = useDisclosure();
  const code = useRef<HTMLElement>(null);
  return (
    <section aria-labelledby="cof-check">
      <h2 id="cof-check" className="flex items-center gap-2 text-[15px] font-semibold leading-[22px] text-fg">
        <ShieldCheck aria-hidden className="size-4 shrink-0" /> {t('cof.p.check')}
      </h2>
      <p className="mt-1 text-[15px] leading-[22px] text-fg-2">{t('cof.p.checkLead')}</p>
      <Fingerprint head={head} tail={tail} className="mt-3" />
      <div className="mt-3 grid grid-cols-[18px_minmax(0,1fr)] gap-x-2.5 rounded-lg bg-accent-tint px-3.5 py-3">
        <Eye aria-hidden className="mt-0.5 size-[18px] text-accent" />
        <div className="min-w-0 text-[15px] leading-[22px] text-fg">
          {t('cof.p.compare', { name })}{' '}
          <button {...why.button} className="clink">{t('cof.p.why')}</button>
          <Reveal {...why.panel} className="pt-2">
            <p className="text-[13px] leading-5 text-fg-2">{t('cof.p.whyBody', { name })}</p>
          </Reveal>
        </div>
      </div>
      <button {...full.button} className="clink mt-2 inline-flex min-h-7 items-center text-[13px] leading-5 text-fg-2">{t('cof.p.full')}</button>
      <Reveal {...full.panel} className="space-y-2 pt-2">
        <code ref={code} className="mono block select-all break-all rounded-lg bg-surface-2 p-3 text-[13px] leading-5 text-fg">{address}</code>
        <CopyControl text={address} what={t('cof.copyWhat.address')} label={t('cof.p.copyAddress')} onFail={() => selectText(code.current)} />
      </Reveal>
    </section>
  );
}

