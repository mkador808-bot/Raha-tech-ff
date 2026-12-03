'use client';

import Script from 'next/script';
import { useRef } from 'react';

const BOTPRESS_BASE_URL = 'https://vdk-viber-runtime-prod.bot.botpress.host';
const BOTPRESS_BOT_ID = 'c0362319-cb1a-4f0a-a2df-e68131afcea5';

declare global {
  interface Window {
    VdkEdgeWebchat?: {
      mount: (config: Record<string, unknown>) => void;
    };
  }
}

export default function BotpressWebchat() {
  const mountedRef = useRef(false);

  const handleLoad = () => {
    if (mountedRef.current || typeof window === 'undefined') return;
    mountedRef.current = true;

    fetch(`${BOTPRESS_BASE_URL}/edge/bots/${BOTPRESS_BOT_ID}/config`)
      .then((res) => res.json())
      .then(({ webchat }) => {
        window.VdkEdgeWebchat?.mount({
          ...webchat,
          mode: 'bubble',
          baseUrl: BOTPRESS_BASE_URL,
          botId: BOTPRESS_BOT_ID,
        });
      })
      .catch((err) => {
        mountedRef.current = false;
        console.error('Failed to initialize Botpress Webchat:', err);
      });
  };

  return (
    <Script
      id="botpress-webchat-script"
      src={`${BOTPRESS_BASE_URL}/edge/webchat.js`}
      strategy="afterInteractive"
      onLoad={handleLoad}
    />
  );
}
