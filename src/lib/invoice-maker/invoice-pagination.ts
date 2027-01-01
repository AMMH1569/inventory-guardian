export type InvoicePageSlice = {
  start: number;
  end: number;
};

export type InvoiceKeepTogetherRange = {
  start: number;
  end: number;
};

export function paginateInvoiceHeight(
  totalHeight: number,
  pageHeight: number,
  safeBreaks: number[],
  keepTogether: InvoiceKeepTogetherRange[] = [],
): InvoicePageSlice[] {
  if (!Number.isFinite(totalHeight) || totalHeight <= 0) {
    throw new Error("Invoice content height must be positive.");
  }
  if (!Number.isFinite(pageHeight) || pageHeight <= 0) {
    throw new Error("Invoice page height must be positive.");
  }

  const validRanges = keepTogether
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.start >= 0 &&
        range.end > range.start &&
        range.end <= totalHeight,
    )
    .sort((a, b) => a.start - b.start);
  const validBreaks = Array.from(
    new Set(
      safeBreaks.filter(
        (point) =>
          Number.isFinite(point) &&
          point > 0 &&
          point < totalHeight &&
          !validRanges.some((range) => point > range.start && point < range.end),
      ),
    ),
  ).sort((a, b) => a - b);

  const pages: InvoicePageSlice[] = [];
  let start = 0;
  while (totalHeight - start > pageHeight) {
    let end = start + pageHeight;
    const crossingRange = validRanges.find((range) => range.start < end && range.end > end);
    if (crossingRange) {
      const precedingBreak = validBreaks.filter(
        (point) => point > start && point <= crossingRange.start,
      );
      end = precedingBreak.at(-1) ?? crossingRange.start;
    } else {
      const precedingBreak = validBreaks.filter((point) => point > start && point <= end);
      end = precedingBreak.at(-1) ?? end;
    }

    if (end <= start) {
      throw new Error("Invoice content has a keep-together section taller than an A4 page.");
    }
    pages.push({ start, end });
    start = end;
  }

  pages.push({ start, end: totalHeight });
  return pages;
}
