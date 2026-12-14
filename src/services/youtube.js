/**
 * YouTube IFrame player bootstrap and the singleton API promise.
 */

let ytApiPromise = null;

export function loadYT(){
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      let done = false;
      const ok = () => { if (done) return; done = true; resolve(window.YT); };
      const fail = () => { if (done) return; done = true; reject(new Error('yt api')); };
      window.onYouTubeIframeAPIReady = ok;
      if (!document.querySelector('script[data-yt-api]')) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.async = true;
        s.setAttribute('data-yt-api', '1');
        s.onerror = fail;
        document.head.appendChild(s);
      }
      setTimeout(() => { if (window.YT && window.YT.Player) ok(); }, 4000);
      setTimeout(() => { if (!(window.YT && window.YT.Player)) fail(); }, 15000);
    });
    ytApiPromise.catch(() => { ytApiPromise = null; });
    return ytApiPromise;
  }
