import React, { useEffect, useRef, useState } from 'react';
import { GlassRain } from './glassRain.ts';
import graduates from '../../assets/login/graduates.webp';

// Adapted from Study Birds GlassAuthLayout, source commit f9ec57a.
// Authentication remains owned by the CRM's existing AuthProvider.
export default function LoginScene({ progress, rejected, children }) {
  const canvas = useRef(null);
  const rain = useRef(null);
  const written = useRef(progress);
  const ready = useRef(false);
  const [live, setLive] = useState(false);
  written.current = progress;

  useEffect(() => {
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const photo = new Image();
    let gone = false;
    let intro;
    photo.onload = () => {
      if (gone || !canvas.current) return;
      // The static photo and fields stay usable when WebGL2 is unavailable.
      try { rain.current = new GlassRain(canvas.current, photo, { rtl: true, calm }); }
      catch { return; }
      setLive(true);
      intro = window.setTimeout(() => {
        ready.current = true;
        rain.current?.setReveal(0.3 + written.current * 0.6);
      }, calm ? 0 : 1150);
    };
    photo.src = graduates;
    return () => {
      gone = true;
      clearTimeout(intro);
      rain.current?.destroy();
      rain.current = null;
      ready.current = false;
    };
  }, []);
  useEffect(() => {
    if (ready.current) rain.current?.setReveal(0.3 + progress * 0.6);
  }, [progress]);
  useEffect(() => { if (rejected) rain.current?.refog(); }, [rejected]);

  return (
    <section className="glass-scene" aria-label="مساحة عمل Study Birds CRM">
      <div className="glass-pane" aria-hidden="true">
        <img src={graduates} alt="" fetchPriority="high" />
        <canvas ref={canvas} className={live ? '' : 'glass-hidden'} onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect();
          rain.current?.wipeAt(event.clientX - box.left, event.clientY - box.top);
        }} />
      </div>
      <div className="glass-shell"><div className="glass-form">{children}</div></div>
    </section>
  );
}
