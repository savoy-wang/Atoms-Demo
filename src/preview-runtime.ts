import React from 'react';
import * as DOM from 'react-dom/client';
import * as LegacyDOM from 'react-dom';
import * as JSX from 'react/jsx-runtime';
import * as Icons from 'lucide-react';
(window as any).__studioRuntime = {
  react: React,
  'react-dom/client': DOM,
  'react-dom': LegacyDOM,
  'react/jsx-runtime': JSX,
  'lucide-react': Icons,
};

// Runs inside the generated app's sandbox. Only the parent frame may request a capture.
import { toJpeg } from 'html-to-image';
window.addEventListener('message', async (event) => {
  if (
    event.source !== parent ||
    event.data?.type !== 'studio:capture' ||
    typeof event.data.requestId !== 'string'
  ) {
    return;
  }
  const requestId = event.data.requestId;
  try {
    const boundedWait = (promise: Promise<unknown>, ms: number) =>
      Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
    await boundedWait(document.fonts.ready, 2500);
    const viewportImages = Array.from(document.images).filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
    });
    await boundedWait(Promise.all(viewportImages.map((img) => img.decode().catch(() => {}))), 2500);
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        r.top < innerHeight &&
        r.bottom > 0 &&
        s.visibility !== 'hidden' &&
        s.display !== 'none'
      );
    };
    const metrics = {
      width: innerWidth,
      height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      overflowX: document.documentElement.scrollWidth > innerWidth + 2,
      headings: Array.from(document.querySelectorAll('h1,h2,h3'))
        .slice(0, 20)
        .map((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return {
            text: el.textContent?.slice(0, 120),
            font: s.fontFamily,
            size: s.fontSize,
            top: Math.round(r.top),
            width: Math.round(r.width),
          };
        }),
      images: Array.from(document.images).map((el) => {
        const r = el.getBoundingClientRect(),
          s = getComputedStyle(el);
        return {
          alt: el.alt,
          loaded: el.complete && el.naturalWidth > 0,
          visible: visible(el),
          inViewport: visible(el),
          displayed:
            r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none',
          top: Math.round(r.top),
          height: Math.round(r.height),
          width: Math.round(r.width),
        };
      }),
      controls: Array.from(document.querySelectorAll('button,a,input'))
        .filter(visible)
        .slice(0, 35)
        .map((el) => ({
          text: (
            el.textContent ||
            el.getAttribute('placeholder') ||
            el.getAttribute('aria-label') ||
            ''
          ).slice(0, 70),
          height: Math.round(el.getBoundingClientRect().height),
        })),
      text: document.body.innerText.slice(0, 6000),
    };
    const scale = Math.min(1, 1100 / innerWidth);
    const screenshot = await Promise.race([
      toJpeg(document.documentElement, {
        quality: 0.72,
        pixelRatio: 1,
        width: innerWidth,
        height: innerHeight,
        canvasWidth: Math.round(innerWidth * scale),
        canvasHeight: Math.round(innerHeight * scale),
        backgroundColor: getComputedStyle(document.body).backgroundColor,
        filter: (node) => !(node instanceof HTMLScriptElement),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Error('页面截图超时，请刷新预览重试')), 20000)
      ),
    ]);
    parent.postMessage({ type: 'studio:capture-result', requestId, screenshot, metrics }, '*');
  } catch (e) {
    parent.postMessage(
      { type: 'studio:capture-result', requestId, error: '截图失败：' + (e as Error).message },
      '*'
    );
  }
});
