/**
 * The Steam store page, in one place. Every Steam button on the website reads it.
 *
 * While the page is in review (no App ID yet), the buttons say "Coming soon to Steam" and lead nowhere.
 * When Steam gives the page its App ID (the number in store.steampowered.com/app/<id>/), put it here: every
 * button becomes "Wishlist on Steam" and links to the store page, and the closing section shows Steam's own widget.
 */
export const STEAM_APP_ID = '';

export const steamUrl = (id = STEAM_APP_ID) => (id ? `https://store.steampowered.com/app/${id}/` : '');
