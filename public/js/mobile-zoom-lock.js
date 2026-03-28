(function () {
  var isTouchDevice = window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window || navigator.maxTouchPoints > 0;

  if (!isTouchDevice) {
    return;
  }

  var lastTouchEnd = 0;

  document.addEventListener(
    "touchstart",
    function (event) {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  document.addEventListener(
    "touchmove",
    function (event) {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  document.addEventListener(
    "touchend",
    function (event) {
      var now = Date.now();

      if (now - lastTouchEnd <= 300) {
        event.preventDefault();
      }

      lastTouchEnd = now;
    },
    { passive: false }
  );

  document.addEventListener("gesturestart", function (event) {
    event.preventDefault();
  });

  document.addEventListener("gesturechange", function (event) {
    event.preventDefault();
  });

  document.addEventListener("gestureend", function (event) {
    event.preventDefault();
  });
})();
