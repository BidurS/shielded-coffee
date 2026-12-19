import { ExternalLink } from 'lucide-react';
import { CopyControl } from '@/components/ui';
import { Qr } from '@/components/Qr';
import { useDisclosure } from '@/lib/disclosure';
import { useT } from '@/i18n/context';
import { DisclosureButton, Reveal } from './Disclosure';

/** The ways to pay that are not the main button, out of the way until asked for. */
export function OtherWays({ address, sendUrl, head, pageUrl, inert }: { address: string; sendUrl: string; head: string; pageUrl: string; inert?: boolean }) {
  const t = useT();
  const d = useDisclosure();
  const phone = useDisclosure();
  const host = (() => {
    try {
      return new URL(pageUrl).host;
    } catch {
      return '';
    }
  })();
  return (
    <div className="text-center">
      <DisclosureButton {...d.button} open={d.open}>{t('cof.p.otherWays')}</DisclosureButton>
      <Reveal {...d.panel} className="space-y-3 pt-2 text-left">
        <CopyControl text={address} what={t('cof.copyWhat.address')} label={t('cof.p.copyAddress')} className="w-full" />
        <div>
          <a href={inert ? undefined : sendUrl} target="_blank" rel="noopener noreferrer" aria-disabled={inert || undefined} onClick={(e) => inert && e.preventDefault()} className="cbtn cbtn-line w-full">
            {t('cof.p.sendForm')} <ExternalLink aria-hidden className="size-4 shrink-0 opacity-70" />
          </a>
          <p className="mt-1.5 text-center text-[13px] leading-5 text-fg-3">{t('cof.p.sendFormHelp')}</p>
        </div>
        <div className="hidden text-center pointer-fine:@5xl:block">
          <DisclosureButton {...phone.button} open={phone.open}>{t('cof.p.phone')}</DisclosureButton>
          <Reveal {...phone.panel} className="flex flex-col items-center gap-2 pt-2">
            {phone.open && <Qr text={pageUrl} label={t('cof.p.phone')} />}
            <p className="text-[13px] leading-5 text-fg-3">{host} · {t('cof.p.qrStarts')} <span className="mono text-fg">{head}</span></p>
          </Reveal>
        </div>
      </Reveal>
    </div>
  );
}
