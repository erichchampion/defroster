'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useI18n } from '@/lib/contexts/I18nContext';
import { useServices } from '@/lib/contexts/ServicesContext';
import { eraseUserData } from '@/lib/utils/erase-user-data';
import { GitHub } from './Icons';

export default function Footer() {
  const { t } = useI18n();
  const services = useServices();
  const [erasing, setErasing] = useState(false);
  const [eraseFailed, setEraseFailed] = useState(false);

  const handleErase = async () => {
    if (!window.confirm(t.footer.eraseConfirm)) return;

    setErasing(true);
    setEraseFailed(false);

    if (await eraseUserData(services)) {
      // Start again from a clean state
      window.location.reload();
      return;
    }

    setEraseFailed(true);
    setErasing(false);
  };

  return (
    <footer className="footer">
      <div className="wrap footer-inner">
        <div className="footer-brand">
          <span className="df-logo" aria-hidden="true">
            <Image src="/appicon/defroster-512x512.png" alt="" width={26} height={26} className="df-logo-img" />
          </span>
          <span className="df-wordmark" style={{ fontSize: '1.05rem' }}>Defroster</span>
        </div>
        <p className="footer-priv">{t.footer.privacy}</p>
        <a
          className="footer-link"
          href="https://github.com/erichchampion/defroster"
          target="_blank"
          rel="noopener noreferrer"
        >
          <GitHub size={18} /> {t.footer.open}
        </a>
      </div>
      <div className="wrap">
        <button type="button" className="footer-erase" onClick={handleErase} disabled={erasing}>
          {t.footer.erase}
        </button>
        {eraseFailed && <p className="footer-disc" role="alert">{t.footer.eraseFailed}</p>}
        <p className="footer-disc">{t.footer.disclaimer}</p>
      </div>
    </footer>
  );
}
