/**
 * ¿Está este elemento cerca de la pantalla? Dos márgenes a propósito: la foto
 * se prepara al acercarse (800 px) y se suelta cuando ya está lejos (2400 px),
 * para que un vaivén corto de scroll no la monte y desmonte sin parar.
 *
 * Los observadores son compartidos: un álbum puede tener cientos de marcos.
 */
const SHOW_MARGIN = '800px 0px';
const HIDE_MARGIN = '2400px 0px';

type Listener = (near: boolean) => void;

const listeners = new Map<Element, Listener>();
let showObserver: IntersectionObserver | null = null;
let hideObserver: IntersectionObserver | null = null;

export function watchNearViewport(el: Element, listener: Listener): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    listener(true);
    return () => {};
  }
  showObserver ??= new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) listeners.get(e.target)?.(true); });
  }, { rootMargin: SHOW_MARGIN });
  hideObserver ??= new IntersectionObserver(entries => {
    entries.forEach(e => { if (!e.isIntersecting) listeners.get(e.target)?.(false); });
  }, { rootMargin: HIDE_MARGIN });

  listeners.set(el, listener);
  showObserver.observe(el);
  hideObserver.observe(el);
  return () => {
    listeners.delete(el);
    showObserver?.unobserve(el);
    hideObserver?.unobserve(el);
  };
}
