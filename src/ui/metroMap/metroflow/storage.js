// Where metroflow keeps the layout of the map (positions, hidden and collapsed nodes...) and the
// appearance chosen by the user. By default, the local storage of the browser, where every map
// shares the same layout unless the page gives each map its own key (options.layoutKey). A page
// where the local storage is not suitable (e.g. a VS Code webview) gives its own storage
// (options.storage), with the same synchronous getItem / setItem / removeItem.

const DEFAULT_LAYOUT_KEY = "metro-layout-state";
export const AESTHETICS_KEY = "metro-aesthetics";

const browserStorage = {
    getItem(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;  // e.g. storage disabled
        }
    },
    setItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {
            // e.g. storage full or disabled: the layout is just not kept
        }
    },
    removeItem(key) {
        try {
            localStorage.removeItem(key);
        } catch {
            // nothing to remove
        }
    },
};

let backend = browserStorage;
let layoutKey = DEFAULT_LAYOUT_KEY;

export function setStorage(storage, key) {
    backend = storage || browserStorage;
    layoutKey = key || DEFAULT_LAYOUT_KEY;
}

export const storage = {
    getItem: key => backend.getItem(key),
    setItem: (key, value) => backend.setItem(key, value),
    removeItem: key => backend.removeItem(key),
};

export function getLayoutKey() {
    return layoutKey;
}
