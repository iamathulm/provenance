/** Shared by the client theme switcher and the server layout's pre-paint script. */
export const THEME_KEY = "provenance-theme";

/**
 * Runs in <head> before first paint: marks scripting as on (reveal effects only hide content when
 * script can show it again) and applies a stored theme so dark never flashes light.
 */
export const THEME_SCRIPT = `document.documentElement.classList.add("js");try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t}}catch(e){}`;
