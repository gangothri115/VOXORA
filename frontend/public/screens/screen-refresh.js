// The React shell keeps visited screens mounted (hidden) so calls survive navigation.
// Data screens load once, so they would show pre-call numbers after a call ends.
// Reload such a screen when it becomes visible again after having been hidden.
(() => {
  let wasHidden = false;
  window.addEventListener('message', event => {
    if (event.origin !== window.location.origin || event.data?.type !== 'voxora:screen-active') return;
    if (event.data.active === true) {
      if (wasHidden) {
        wasHidden = false;
        window.location.reload();
      }
    } else {
      wasHidden = true;
    }
  });
})();
