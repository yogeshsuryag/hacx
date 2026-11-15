export function shouldLoadFavorites(tab: string, loaded: boolean): boolean {
  return tab === "favorites" && !loaded;
}
