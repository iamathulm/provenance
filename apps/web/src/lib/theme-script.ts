/** Shared by the client theme switcher and the server layout's pre-paint script. */
export const THEME_KEY = "provenance-theme";

/** Runs in <head> before first paint, so a stored dark theme never flashes light. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t}}catch(e){}`;
