(function (root) {
  const VERSION = "1.1.2";
  const BUILD = "20261225-no-map-filter";
  const info = {
    version: VERSION,
    build: BUILD,
    label: "v" + VERSION + " (build " + BUILD + ")",
  };
  root.NAV_VERSION = info;
  const paint = () => {
    const el = root.document && root.document.getElementById("appVer");
    if (el) el.textContent = info.label;
  };
  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", paint);
    else paint();
  }
})(typeof window !== "undefined" ? window : globalThis);
