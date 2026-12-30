export interface MenuItem {
  label: string;
  action: () => void;
}

let closeMenu: (() => void) | undefined;

/** Show a menu where the user clicked, until they choose an item or leave it. */
export function showContextMenu(event: MouseEvent, items: MenuItem[]) {
  closeMenu?.();
  if (items.length === 0) {
    return;
  }
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  for (const { label, action } of items) {
    const button = document.createElement("button");
    button.setAttribute("role", "menuitem");
    button.textContent = label;
    // a long condition is cut off
    button.title = label;
    button.addEventListener("click", () => {
      closeMenu?.();
      action();
    });
    menu.append(button);
  }
  document.body.append(menu);

  // next to the mouse, but inside the view
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(0, Math.min(event.clientX, innerWidth - width))}px`;
  menu.style.top = `${Math.max(0, Math.min(event.clientY, innerHeight - height))}px`;

  const listeners = new AbortController();
  closeMenu = () => {
    listeners.abort();
    menu.remove();
    closeMenu = undefined;
  };
  const closeOutside = (e: Event) => {
    if (!menu.contains(e.target as Node)) {
      closeMenu?.();
    }
  };
  // capture, since the map stops some of these events
  const options = { capture: true, signal: listeners.signal };
  window.addEventListener("mousedown", closeOutside, options);
  window.addEventListener("wheel", closeOutside, options);
  window.addEventListener("blur", () => closeMenu?.(), options);
  window.addEventListener(
    "keydown",
    (e) => e.key === "Escape" && closeMenu?.(),
    options
  );
  menu.addEventListener("contextmenu", (e) => e.preventDefault());
}
