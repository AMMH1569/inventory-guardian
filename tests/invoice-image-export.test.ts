import { expect, test } from "bun:test";
import { downloadInvoiceImageFiles, isMobileDevice } from "../src/lib/invoice-maker/invoice-pdf";

test("mobile detection covers Android, iPhone, and touch-screen iPads", () => {
  expect(isMobileDevice("Mozilla/5.0 (Linux; Android 15)", "Linux armv8l", 5)).toBe(true);
  expect(isMobileDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)", "iPhone", 5)).toBe(true);
  expect(isMobileDevice("Mozilla/5.0 (Macintosh)", "MacIntel", 5)).toBe(true);
  expect(isMobileDevice("Mozilla/5.0 (Windows NT 10.0)", "Win32", 0)).toBe(false);
});

test("downloadInvoiceImageFiles starts one named PNG download per invoice page", () => {
  const anchors: {
    href: string;
    download: string;
    style: { display: string };
    clicked: boolean;
    removed: boolean;
    click: () => void;
    remove: () => void;
  }[] = [];
  const appended: unknown[] = [];
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let objectUrlId = 0;

  try {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: (tag: string) => {
          expect(tag).toBe("a");
          const anchor = {
            href: "",
            download: "",
            style: { display: "" },
            clicked: false,
            removed: false,
            click() {
              anchor.clicked = true;
            },
            remove() {
              anchor.removed = true;
            },
          };
          anchors.push(anchor);
          return anchor;
        },
        body: { appendChild: (anchor: unknown) => appended.push(anchor) },
      },
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { setTimeout: () => 1 },
    });
    URL.createObjectURL = () => `blob:invoice-${++objectUrlId}`;
    URL.revokeObjectURL = () => undefined;

    const pages = [
      new File(["page one"], "Invoice-C-001.png", { type: "image/png" }),
      new File(["page two"], "Invoice-C-001-page-002.png", { type: "image/png" }),
    ];
    downloadInvoiceImageFiles(pages);

    expect(anchors.map((anchor) => anchor.download)).toEqual([
      "Invoice-C-001.png",
      "Invoice-C-001-page-002.png",
    ]);
    expect(anchors.map((anchor) => anchor.href)).toEqual(["blob:invoice-1", "blob:invoice-2"]);
    expect(anchors.every((anchor) => anchor.clicked && anchor.removed)).toBe(true);
    expect(appended).toEqual(anchors);
  } finally {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: originalDocument,
    });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  }
});
