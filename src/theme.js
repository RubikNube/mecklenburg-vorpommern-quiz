// Run before the stylesheet so the first paint uses the saved preference.
(() => {
  const key = "mvQuizTheme";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const chromeColor = document.querySelector('meta[name="theme-color"]');
  let preference = "system";
  try {
    const saved = localStorage.getItem(key);
    if (saved === "dark" || saved === "light") preference = saved;
  } catch { /* Storage may be blocked. */ }

  function applyTheme() {
    const dark = preference === "system" ? system.matches : preference === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    chromeColor.content = dark ? "#101c1b" : "#f5f4ed";
  }

  applyTheme();
  system.addEventListener("change", applyTheme);
  document.addEventListener("DOMContentLoaded", () => {
    const select = document.querySelector("#theme");
    select.value = preference;
    select.addEventListener("change", () => {
      preference = select.value;
      applyTheme();
      try {
        localStorage.setItem(key, preference);
      } catch { /* Keep the choice for this page even if saving fails. */ }
    });
  });
})();
