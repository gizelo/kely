export function postsPath(brandId: string, empty = false) {
  const query = new URLSearchParams({ brand: brandId });
  if (empty) query.set("new", "");
  return `/studio?${query}`;
}
