/** Page DOM is replaceable; persistent services belong outside this scope. */
export function registerPageFeature(
  mount: () => void | (() => void),
  events: Pick<Document, 'addEventListener' | 'removeEventListener'> = document,
) {
  let dispose: void | (() => void);
  const unmount = () => {
    const stop = dispose;
    dispose = undefined;
    stop?.();
  };
  const start = () => {
    unmount();
    dispose = mount();
  };
  events.addEventListener('astro:page-load', start);
  events.addEventListener('astro:before-swap', unmount);
  start();
  return () => {
    events.removeEventListener('astro:page-load', start);
    events.removeEventListener('astro:before-swap', unmount);
    unmount();
  };
}
