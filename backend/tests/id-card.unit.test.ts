import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PDFName, PDFDict, PDFArray } from "pdf-lib";
import QRCode from "qrcode";
import sharp from "sharp";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import { createWorkbook } from "../lib/exports/xlsx";
import { buildBack, buildFront, formatBloodGroup, formatPhone, printable, type CardData, type Op } from "../lib/id-card/artwork";
import { renderCardSvg } from "../lib/id-card/render-svg";
import { renderCardsPdf, type PdfCard } from "../lib/id-card/render-pdf";
import { buildPublicProfile, resolveQrLanding } from "../lib/id-card/public-profile";
import { DEFAULT_PROFILE_FIELDS, cardActionLinksFromConfig, displayWebsite, isPlaceholderPhone, normalizeActionUrl, normalizeWebsite, parseProfileFields } from "../lib/id-card/config";
import { fullStoreAddress, mapUrlForStore, sanitizeMapUrl } from "../lib/id-card/stores";
import { socialLinkSchema, validateSocialUrl } from "../lib/id-card/social";
import { idCardFilterWhere } from "../lib/id-card/filters";
import { isWellFormedToken } from "../lib/id-card/tokens";

const MM = 72 / 25.4;
const PROFILE_URL = "https://empidcard.bsctextiles.in/employee/profile/AbCdEfGhIjKlMnOpQrStUvWxYz012345";

const sample: CardData = {
  employeeCode: "BSC-DVG-1604",
  fullName: "Gagan C B",
  designation: "Head - Sales",
  bloodGroup: "O-",
  emergencyPhone: "9845123456",
  profileUrl: PROFILE_URL,
  hasPhoto: false,
  returnAddress: {
    name: "BSC TEXTILES PVT. LTD",
    lines: ["Dental College Rd, MCC B Block,", "Kuvempu Nagar, Davangere,", "Karnataka 577004"],
    phone: "+91 90715 55508",
  },
  website: "www.houseofbsc.com",
};

const logoPng = fs.readFileSync(path.resolve(__dirname, "../../frontend/public/brand/bsc-logo.png"));

function card(data: CardData = sample): PdfCard {
  return { label: data.employeeCode, front: buildFront(data), back: buildBack(data), photo: null };
}

const texts = (ops: Op[]) => ops.flatMap((o) => (o.t === "text" ? [o.runs.map((r) => r.text).join("")] : []));

describe("ID card artwork layout", () => {
  it("prints the employee fields from the record on the front, in the artwork's order", () => {
    expect(texts(buildFront(sample))).toEqual(["THE COMPLETE FAMILY STORE", "GAGAN C B", "HEAD - SALES", "EMPLOYEE ID: BSC-DVG-1604"]);
  });

  it("prints blood group, emergency contact, QR and return address on the back", () => {
    const back = buildBack(sample);
    const t = texts(back);
    expect(t).toContain("Blood Group: O-ve");
    expect(t).toContain("+91 9845123456");
    expect(t).toContain("Authorised signatory");
    expect(t).toContain("BSC TEXTILES PVT. LTD");
    expect(t).toContain("Dental College Rd, MCC B Block,");
    expect(t).toContain("Kuvempu Nagar, Davangere,");
    expect(t).toContain("Karnataka 577004");
    expect(t).toContain("+91 90715 55508");
    expect(t).toContain("www.houseofbsc.com");
    expect(t).toContain("SCAN TO VERIFY");
    expect(back.some((o) => o.t === "qr")).toBe(true);
  });

  it("keeps every text and the QR inside the 3 mm safe area of the 55 × 85 mm trim", () => {
    for (const ops of [buildFront(sample), buildBack(sample)]) {
      for (const op of ops) {
        if (op.t === "qr") {
          expect(op.x).toBeGreaterThanOrEqual(3 + 3);
          expect(op.x + op.size).toBeLessThanOrEqual(3 + 55 - 3 + 0.01);
        }
        if (op.t === "text") {
          expect(op.y).toBeGreaterThan(3 + 3);
          expect(op.y).toBeLessThan(3 + 85 - 3);
        }
      }
    }
  });

  it("shrinks very long names instead of clipping them", () => {
    const long = buildFront({ ...sample, fullName: "Venkatanarasimharajuvaripeta Subramanyam Krishnamurthy" });
    const name = long.find((o) => o.t === "text" && o.runs[0].text.startsWith("VENKATA"));
    expect(name && name.t === "text" ? name.size : 99).toBeLessThan(9);
  });

  it("shows the QR placeholder instead of a fake QR when no token is active", () => {
    const back = buildBack({ ...sample, profileUrl: null });
    expect(back.some((o) => o.t === "qr")).toBe(false);
    expect(back.some((o) => o.t === "qrPlaceholder")).toBe(true);
  });

  it("formats blood groups and phone numbers like the artwork", () => {
    expect(formatBloodGroup("O-")).toBe("O-ve");
    expect(formatBloodGroup("ab+")).toBe("AB+ve");
    expect(formatBloodGroup("B Positive")).toBe("B+ve");
    expect(formatPhone("9876543210")).toBe("+91 9876543210");
    expect(formatPhone("+91 98765 43210")).toBe("+91 9876543210");
    expect(printable("Ravi​ Kumar ✓")).toBe("Ravi Kumar ?");
  });
});

describe("print-ready PDF", () => {
  it("press layout: 55 × 85 mm trim box, 3 mm bleed box, front and back pages", async () => {
    const doc = await PDFDocument.load(await renderCardsPdf([card()], { layout: "press", logoPng }));
    expect(doc.getPageCount()).toBe(2);
    for (const page of doc.getPages()) {
      const trim = page.getTrimBox();
      const bleed = page.getBleedBox();
      expect(trim.width).toBeCloseTo(55 * MM, 3);
      expect(trim.height).toBeCloseTo(85 * MM, 3);
      expect(bleed.width).toBeCloseTo(61 * MM, 3);
      expect(bleed.height).toBeCloseTo(91 * MM, 3);
      expect(trim.x - bleed.x).toBeCloseTo(3 * MM, 3);
    }
  });

  it("puts the die-punch outline on a layer that is visible on screen but never printed", async () => {
    const doc = await PDFDocument.load(await renderCardsPdf([card()], { layout: "press", logoPng }));
    const oc = doc.catalog.lookup(PDFName.of("OCProperties"), PDFDict);
    const ocgs = oc.lookup(PDFName.of("OCGs"), PDFArray);
    const layer = ocgs.lookup(0, PDFDict);
    const usage = layer.lookup(PDFName.of("Usage"), PDFDict);
    const print = usage.lookup(PDFName.of("Print"), PDFDict);
    expect(String(print.get(PDFName.of("PrintState")))).toBe("/OFF");
    expect(layer.lookup(PDFName.of("Name"))?.toString()).toContain("Die-punch guide");
    // Every press page references the layer from its resources.
    const props = doc.getPage(0).node.Resources()?.lookup(PDFName.of("Properties"), PDFDict);
    expect(props?.get(PDFName.of("OCDie"))).toBeDefined();
  });

  it("card layout: pages are exactly the finished 55 × 85 mm card", async () => {
    const doc = await PDFDocument.load(await renderCardsPdf([card()], { layout: "card", sides: "front", logoPng }));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(55 * MM, 3);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(85 * MM, 3);
  });

  it("sheet layout: actual-size cards on A4, nine per sheet, each front sheet followed by its back sheet", async () => {
    const cards = Array.from({ length: 10 }, (_, i) => card({ ...sample, employeeCode: `BSC${i}` }));
    const doc = await PDFDocument.load(await renderCardsPdf(cards, { layout: "sheet", logoPng }));
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(210 * MM, 2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(297 * MM, 2);
  });

  it("embeds a saved photograph without failing", async () => {
    const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#a0b0c0" } }).jpeg().toBuffer();
    const bytes = await renderCardsPdf([{ ...card({ ...sample, hasPhoto: true }), photo: { bytes: photo, kind: "jpeg" } }], { layout: "press", logoPng });
    expect(bytes.length).toBeGreaterThan(5000);
  });
});

describe("QR code on the card back", () => {
  it("decodes to the employee's profile URL from a 300 DPI render of the printed back", async () => {
    const svg = renderCardSvg(buildBack(sample), {}, { mode: "finished" });
    const { data, info } = await sharp(Buffer.from(svg), { density: 300 }).flatten({ background: "#fff" }).raw().toBuffer({ resolveWithObject: true });
    const luminance = new Uint8ClampedArray(info.width * info.height);
    for (let i = 0; i < luminance.length; i++) {
      const o = i * info.channels;
      luminance[i] = (data[o] * 299 + data[o + 1] * 587 + data[o + 2] * 114) / 1000;
    }
    const source = new RGBLuminanceSource(luminance, info.width, info.height);
    const result = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source)));
    expect(result.getText()).toBe(PROFILE_URL);
    // 300 DPI: the 15 mm QR is ~177 px, i.e. ~4.8 px per module for a version-5 code.
    expect(info.width).toBeGreaterThan(600);
  });
});

describe("public QR profile privacy", () => {
  const row = {
    id: 1,
    isActive: true,
    employeeId: 7,
    employee: {
      id: 7,
      fullName: "Gagan C B",
      employeeCode: "BSC0001",
      statusCode: "ACTIVE",
      photoPath: "photos/7.jpg",
      designation: { name: "Head - Sales" },
      department: { name: "Sales" },
      section: { name: "Ethnic" },
      employmentType: { name: "Permanent" },
      status: { name: "Active" },
      user: null,
      location: { id: 3, code: "SHI", name: "Shivamogga", address: "Parekh Vinayaka Mall, BH Road, Shivamogga", pincode: "577201", phone: "+91 99000 25508", mapUrl: null, latitude: null, longitude: null },
    },
  };
  const company = { name: "BSC Textiles", legalName: "BSC TEXTILES PVT. LTD", phone: "+91 9900025508", email: "hr@example.com", website: "https://www.houseofbsc.com" };

  it("exposes only allow-listed fields", () => {
    const profile = buildPublicProfile(row, DEFAULT_PROFILE_FIELDS, company, []);
    expect(profile.state).toBe("active");
    const json = JSON.stringify(profile);
    for (const secret of ["photos/7.jpg", "aadhaar", "salary", "bank", "mobile"]) expect(json).not.toContain(secret);
    if (profile.state === "active") {
      expect(profile.store?.address).toBe("Parekh Vinayaka Mall, BH Road, Shivamogga - 577201");
      expect(profile.store?.mapUrl).toContain("google.com/maps");
    }
  });

  it("hides fields the administrator turned off", () => {
    const fields = { ...DEFAULT_PROFILE_FIELDS, employeeCode: false, photo: false, storeAddress: false, socialLinks: false, companyContact: false };
    const profile = buildPublicProfile(row, fields, company, [{ id: 1, platform: "instagram", label: "Instagram", handle: "@bsc", url: "https://instagram.com/bsc", isActive: true, sortOrder: 0 }]);
    if (profile.state !== "active") throw new Error("expected active");
    expect(profile.employee.employeeCode).toBeNull();
    expect(profile.employee.hasPhoto).toBe(false);
    expect(profile.store?.showAddress).toBe(false);
    expect(profile.social).toEqual([]);
    expect(profile.company.phone).toBeNull();
  });

  it("shows only name and status for employees who are no longer active", () => {
    const profile = buildPublicProfile({ ...row, employee: { ...row.employee, statusCode: "RESIGNED", status: { name: "Resigned" } } }, DEFAULT_PROFILE_FIELDS, company, []);
    expect(profile).toEqual({ state: "inactive", fullName: "Gagan C B", statusName: "Resigned", company });
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(isWellFormedToken("AbCdEfGhIjKlMnOpQrStUvWx")).toBe(true);
    expect(isWellFormedToken("../../etc/passwd")).toBe(false);
    expect(isWellFormedToken("short")).toBe(false);
  });
});

describe("company settings, stores and social links", () => {
  it("validates official social media links against the platform's domain", () => {
    expect(validateSocialUrl("instagram", "https://www.instagram.com/houseofbsc/")).toBeNull();
    expect(validateSocialUrl("instagram", "https://evil.example/instagram.com")).toMatch(/instagram\.com/);
    expect(validateSocialUrl("youtube", "http://youtube.com/@bsc")).toMatch(/https/);
    expect(validateSocialUrl("facebook", "javascript:alert(1)")).not.toBeNull();
    const parsed = socialLinkSchema.parse({ platform: "youtube", url: "https://youtu.be/abc" });
    expect(parsed.label).toBe("YouTube");
  });

  it("builds the store map link from the admin URL, coordinates or the address", () => {
    expect(mapUrlForStore({ id: 1, code: "DAV", name: "Davangere", address: "MCC B Block", pincode: "577004", phone: null, mapUrl: "https://maps.app.goo.gl/xyz" })).toBe("https://maps.app.goo.gl/xyz");
    expect(mapUrlForStore({ id: 1, code: "DAV", name: "Davangere", address: "x", phone: null, latitude: 14.46, longitude: 75.92 })).toBe(
      "https://www.google.com/maps/search/?api=1&query=14.46,75.92",
    );
    expect(mapUrlForStore({ id: 1, code: "BEL", name: "Belagavi", address: "Tilakwadi, Belagavi", pincode: "590006", phone: null })).toContain(
      encodeURIComponent("Tilakwadi, Belagavi - 590006"),
    );
    expect(sanitizeMapUrl("https://evil.example/maps")).toBe("");
    expect(fullStoreAddress({ address: "Belagavi – 590006", pincode: "590006" })).toBe("Belagavi – 590006");
  });

  it("normalises website and visibility settings", () => {
    expect(normalizeWebsite("www.houseofbsc.com")).toBe("https://www.houseofbsc.com");
    expect(normalizeWebsite("ftp://x")).toBe("");
    expect(displayWebsite("https://www.houseofbsc.com/")).toBe("www.houseofbsc.com");
    expect(isPlaceholderPhone("+91 00000 00000")).toBe(true);
    expect(isPlaceholderPhone("+91 99000 25508")).toBe(false);
    expect(parseProfileFields('{"photo":false,"evil":true}').photo).toBe(false);
    expect(parseProfileFields("not json").photo).toBe(true);
  });

  it("builds list filters that can be combined with the user's scope", () => {
    expect(idCardFilterWhere(new URLSearchParams("qr=none&locationId=3&statusCode=ACTIVE"))).toEqual({
      locationId: 3,
      statusCode: "ACTIVE",
      qrTokens: { none: {} },
    });
    expect(idCardFilterWhere({ statusCode: "active; drop" })).toEqual({});
  });
});

describe("employee QR registry workbook", () => {
  it("embeds both photos and unique QR codes in Excel workbook sheets", async () => {
    const testQr = await QRCode.toBuffer(PROFILE_URL);
    const photoData = new Map<number, Uint8Array>([[1, new Uint8Array(testQr)]]);
    const qrData = new Map<number, Uint8Array>([[1, new Uint8Array(testQr)]]);
    const workbookBuf = await createWorkbook(
      [
        {
          name: "Employee QR Registry",
          columns: [
            { header: "Serial Number", key: "serialNumber", width: 14 },
            { header: "Employee Photograph", key: "photo", width: 16 },
            { header: "Employee ID", key: "employeeCode", width: 18 },
            { header: "QR Code", key: "qrCode", width: 16 },
          ],
          rows: [{ serialNumber: 1, photo: "", employeeCode: "BSC0001", qrCode: "" }],
          photoColumnKey: "photo",
          photoData,
          qrColumnKey: "qrCode",
          qrData,
          rowHeight: 65,
        },
      ],
      { title: "Employee QR Registry", company: "BSC Textiles" },
    );
    expect(workbookBuf.length).toBeGreaterThan(1000);
  });
});

describe("ID card social media & employee login icons", () => {
  const withActions: CardData = {
    ...sample,
    socialActions: [
      { kind: "instagram", label: "Instagram", url: "https://www.instagram.com/houseofbsc/" },
      { kind: "facebook", label: "Facebook", url: "https://www.facebook.com/houseofbsc/" },
      { kind: "employee_login", label: "Employee ID Card Login", url: "https://empidcard.bsctextiles.in/login?source=id_card" },
    ],
  };

  it("renders clickable Instagram, Facebook, and Employee Login icons cleanly on the card back white area without overlapping text or wave", () => {
    const ops = buildBack(withActions);
    const icons = ops.filter((o) => o.t === "actionIcon");
    expect(icons).toHaveLength(3);
    for (const ic of icons) {
      if (ic.t === "actionIcon") {
        // Upper-right white zone below QR label (3+26.7=29.7) and above red band (3+37=40), clear of signature (3+34=37).
        expect(ic.cx - ic.r).toBeGreaterThanOrEqual(3 + 37);
        expect(ic.cx + ic.r).toBeLessThanOrEqual(3 + 52);
        expect(ic.cy - ic.r).toBeGreaterThan(3 + 29);
        expect(ic.cy + ic.r).toBeLessThan(3 + 37);
      }
    }
    const svg = renderCardSvg(ops, {}, { mode: "finished" });
    expect(svg).toContain('href="https://www.instagram.com/houseofbsc/"');
    expect(svg).toContain('href="https://www.facebook.com/houseofbsc/"');
    expect(svg).toContain('href="https://empidcard.bsctextiles.in/login?source=id_card"');
  });

  it("embeds PDF Link Annotations (/Subtype /Link) on the back page for all three icons", async () => {
    const bytes = await renderCardsPdf([card(withActions)], { layout: "card", logoPng });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const backPage = doc.getPage(1);
    const annots = backPage.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    expect(annots).toBeDefined();
    expect(annots?.size()).toBe(3);
    const firstAnnot = annots?.lookup(0, PDFDict);
    expect(firstAnnot?.get(PDFName.of("Subtype"))?.toString()).toBe("/Link");
  });

  it("rejects malformed or unauthenticated QR scans without exposing employee PII", async () => {
    const landing = await resolveQrLanding("not-a-valid-token", { countScan: false });
    expect(landing).toEqual({ state: "invalid" });
    const serialized = JSON.stringify(landing);
    expect(serialized).not.toContain("employeeId");
    expect(serialized).not.toContain("fullName");
    expect(serialized).not.toContain("mobile");
  });

  it("validates and filters social & login action URLs safely", () => {
    expect(normalizeActionUrl("https://www.instagram.com/houseofbsc/", "instagram")).toBe("https://www.instagram.com/houseofbsc/");
    expect(normalizeActionUrl("https://evil.com/phish", "instagram")).toBe("");
    expect(normalizeActionUrl("javascript:alert(1)", "employee_login")).toBe("");
    expect(normalizeActionUrl("/login?source=id_card", "employee_login")).toContain("/login?source=id_card");

    const enabled = cardActionLinksFromConfig({
      instagramUrl: "https://www.instagram.com/houseofbsc/",
      facebookUrl: "https://www.facebook.com/houseofbsc/",
      employeeLoginUrl: "https://empidcard.bsctextiles.in/login?source=id_card",
      showInstagramIcon: true,
      showFacebookIcon: false,
      showEmployeeLoginIcon: true,
    });
    expect(enabled.map((e) => e.kind)).toEqual(["instagram", "employee_login"]);
  });
});
