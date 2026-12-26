// Shared-layout page behavior: the mobile navigation. The color
// palette picker and the Classic Indigo light/dark variant toggle are
// wired by palette.js on every page.
document.addEventListener("DOMContentLoaded", () => {
  // --- Mobile navigation toggle (progressive enhancement) ---
  const navToggle = document.getElementById("nav-toggle");
  const navMenu = document.getElementById("nav-menu");

  if (navToggle && navMenu) {
    const setMenuOpen = (open) => {
      navToggle.setAttribute("aria-expanded", String(open));
      navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };
    const isMenuOpen = () => navToggle.getAttribute("aria-expanded") === "true";

    navToggle.addEventListener("click", () => {
      setMenuOpen(!isMenuOpen());
    });

    // Close after choosing a link
    navMenu.addEventListener("click", (e) => {
      if (e.target.closest("a")) setMenuOpen(false);
    });

    // Close on Escape, returning focus to the toggle
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isMenuOpen()) {
        setMenuOpen(false);
        navToggle.focus();
      }
    });

    // Close when tapping outside the nav
    document.addEventListener("click", (e) => {
      if (isMenuOpen() && !e.target.closest(".site-nav")) setMenuOpen(false);
    });

    // Reset when resizing up to the desktop layout. Safari < 14 has
    // only the deprecated addListener on MediaQueryList.
    const desktopQuery = window.matchMedia("(min-width: 640px)");
    const onDesktopChange = (e) => {
      if (e.matches) setMenuOpen(false);
    };
    if (desktopQuery.addEventListener) {
      desktopQuery.addEventListener("change", onDesktopChange);
    } else if (desktopQuery.addListener) {
      desktopQuery.addListener(onDesktopChange);
    }
  }
});
