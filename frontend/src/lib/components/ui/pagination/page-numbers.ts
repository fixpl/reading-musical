export type PageItem = number | "…";

/** 현재 쪽 둘레와 처음·마지막 쪽만 보이고, 건너뛴 구간은 "…"로 줄여요. */
export function pageNumbers(current: number, pages: number): PageItem[] {
	const wanted = new Set([1, pages, current, current - 1, current + 1, current - 2, current + 2].filter((n) => n >= 1 && n <= pages));
	const items: PageItem[] = [];
	for (const n of [...wanted].sort((a, b) => a - b)) {
		const last = items.at(-1);
		if (typeof last === "number" && n - last > 1) items.push("…");
		items.push(n);
	}
	return items;
}
