(function() {
  const overlay = document.querySelector("[data-page-loader]");

  if (!overlay) {
    return;
  }

  const initialTasks = (overlay.dataset.pageLoaderTasks || "")
    .split(/\s+/)
    .map((task) => task.trim())
    .filter(Boolean);
  const pendingTasks = new Set(initialTasks);
  let isHidden = false;

  function sync() {
    const hasPendingTasks = pendingTasks.size > 0;

    overlay.classList.toggle("page-loader-hidden", !hasPendingTasks);
    overlay.setAttribute("aria-hidden", hasPendingTasks ? "false" : "true");
    document.body.classList.toggle("page-loader-active", hasPendingTasks);

    if (!hasPendingTasks && !isHidden) {
      isHidden = true;
      window.setTimeout(() => {
        if (overlay.parentNode) {
          overlay.parentNode.removeChild(overlay);
        }
      }, 240);
    }
  }

  function complete(taskName) {
    if (typeof taskName === "string" && taskName.trim()) {
      pendingTasks.delete(taskName.trim());
    }

    sync();
  }

  function start(taskName) {
    if (typeof taskName !== "string" || !taskName.trim()) {
      return;
    }

    pendingTasks.add(taskName.trim());
    isHidden = false;
    sync();
  }

  window.__SUFALY_PAGE_LOADER__ = {
    complete,
    finish: complete,
    start,
    hasPendingTasks() {
      return pendingTasks.size > 0;
    },
    pending() {
      return Array.from(pendingTasks);
    }
  };

  sync();
})();
