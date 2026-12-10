/** The user menu asks the question box to open on a phone, whose bar has no button for it. The box is loaded apart from the entry, so the two meet through the window. */
export const OPEN_SEARCH_EVENT = "open-search";

export const openSearch = (): boolean => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
