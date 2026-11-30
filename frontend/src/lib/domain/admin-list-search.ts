const filters = {
  inquiries: ["q", "status", "productionId", "page"],
  members: ["q", "type", "view", "size", "page"]
};

export function adminListSearch(list: keyof typeof filters, current: URLSearchParams) {
  const params = new URLSearchParams();
  for (const key of filters[list]) {
    const value = current.get(key);
    if (value) params.set(key, value);
  }
  return params.size ? `?${params}` : "";
}
