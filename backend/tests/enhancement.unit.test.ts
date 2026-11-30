import { afterEach, describe, expect, it } from "vitest";
import { en, kn, localizedName, translate } from "../lib/i18n/dictionary";
import {
  addressField,
  composeAddress,
  emptyAddress,
  readAddress,
  writeAddress,
} from "../lib/address";
import { resolveAddressPayload } from "../lib/services/address-payload";
import { mapAddressComponents } from "../lib/google/places";
import { autocompletePlaces, PlacesError } from "../lib/google/places";
import { translateTexts } from "../lib/google/translate";

const ENV_KEY = process.env.GOOGLE_MAPS_API_KEY;
const TRANSLATE_KEY = process.env.GOOGLE_TRANSLATE_API_KEY;

afterEach(() => {
  if (ENV_KEY === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
  else process.env.GOOGLE_MAPS_API_KEY = ENV_KEY;
  if (TRANSLATE_KEY === undefined) delete process.env.GOOGLE_TRANSLATE_API_KEY;
  else process.env.GOOGLE_TRANSLATE_API_KEY = TRANSLATE_KEY;
});

describe("i18n dictionary", () => {
  it("has a non-empty Kannada value for every English key", () => {
    const missing = Object.keys(en).filter((key) => !(key in kn));
    expect(missing).toEqual([]);
    const blank = Object.entries(kn).filter(([, value]) => !value.trim());
    expect(blank).toEqual([]);
  });

  it("uses the same keys in both languages", () => {
    expect(Object.keys(kn).sort()).toEqual(Object.keys(en).sort());
  });

  it("translates with variable interpolation and falls back to English", () => {
    expect(translate("kn", "nav.dashboard")).toBe(kn["nav.dashboard"]);
    expect(translate("en", "nav.dashboard")).toBe("Dashboard");
    expect(translate("fr", "nav.dashboard")).toBe("Dashboard");
    expect(translate("en", "missing.key", {}, {})).toBe("missing.key");
    expect(translate("en", "nav.dashboard", { x: 1 })).toBe("Dashboard");
  });

  it("localises master-data names only when a Kannada name exists", () => {
    expect(localizedName({ name: "Sarees", nameKn: "ಸೀರೆಗಳು" }, "kn")).toBe("ಸೀರೆಗಳು");
    expect(localizedName({ name: "Sarees", nameKn: "ಸೀರೆಗಳು" }, "en")).toBe("Sarees");
    expect(localizedName({ name: "Sarees", nameKn: null }, "kn")).toBe("Sarees");
    expect(localizedName(null, "kn")).toBe("—");
  });
});

describe("structured addresses", () => {
  it("round-trips between form values and address objects", () => {
    const address = { ...emptyAddress(), house: "12/A", street: "MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001", country: "India" };
    const values = writeAddress("present", address);
    expect(values[addressField("present", "house")]).toBe("12/A");
    const read = readAddress(values, "present");
    expect(read.city).toBe("Bengaluru");
    expect(composeAddress(read)).toBe("12/A, MG Road, Bengaluru, Karnataka, 560001, India");
  });

  it("copies permanent data when same-as-permanent is selected", () => {
    const input = {
      sameAsPermanent: true,
      permanentHouse: "7",
      permanentStreet: "Station Road",
      permanentCity: "Hubballi",
      permanentState: "Karnataka",
      permanentPincode: "580020",
      permanentCountry: "India",
      presentHouse: "ignored",
    };
    const resolved = resolveAddressPayload(input);
    expect(resolved.present.house).toBe("7");
    expect(resolved.present.city).toBe("Hubballi");
    expect(resolved.columns.currentAddress).toBe("7, Station Road, Hubballi, Karnataka, 580020, India");
    expect(resolved.columns.sameAsPermanent).toBe(true);
  });

  it("reuses stored permanent data when same-as-permanent is toggled without permanent fields", () => {
    const existing = {
      permanentHouse: "9",
      permanentCity: "Belagavi",
      permanentState: "Karnataka",
      permanentPincode: "590001",
      permanentCountry: "India",
    };
    const resolved = resolveAddressPayload({ sameAsPermanent: true }, existing);
    expect(resolved.present.house).toBe("9");
    expect(resolved.present.city).toBe("Belagavi");
  });

  it("keeps present and permanent addresses independent when not linked", () => {
    const resolved = resolveAddressPayload({
      presentCity: "Bengaluru",
      presentState: "Karnataka",
      presentPincode: "560001",
      permanentCity: "Mysuru",
      permanentState: "Karnataka",
      permanentPincode: "570001",
    });
    expect(resolved.present.city).toBe("Bengaluru");
    expect(resolved.permanent.city).toBe("Mysuru");
    expect(resolved.columns.presentCity).toBe("Bengaluru");
    expect(resolved.columns.permanentCity).toBe("Mysuru");
  });
});

describe("Google Places normalisation", () => {
  it("maps address components into structured fields", () => {
    const address = mapAddressComponents(
      [
        { longText: "42", shortText: "42", types: ["street_number"] },
        { longText: "MG Road", shortText: "MG Rd", types: ["route"] },
        { longText: "Shivajinagar", shortText: "Shivajinagar", types: ["sublocality_level_1"] },
        { longText: "Bengaluru", shortText: "Bengaluru", types: ["locality"] },
        { longText: "Bengaluru Urban", shortText: "Bengaluru Urban", types: ["administrative_area_level_2"] },
        { longText: "Karnataka", shortText: "KA", types: ["administrative_area_level_1"] },
        { longText: "560001", shortText: "560001", types: ["postal_code"] },
        { longText: "India", shortText: "IN", types: ["country"] },
      ],
      { latitude: 12.9716, longitude: 77.5946 },
      "ChIJ_test_place",
    );
    expect(address.house).toBe("42");
    expect(address.street).toBe("MG Road");
    expect(address.area).toBe("Shivajinagar");
    expect(address.city).toBe("Bengaluru");
    expect(address.district).toBe("Bengaluru Urban");
    expect(address.state).toBe("Karnataka");
    expect(address.pincode).toBe("560001");
    expect(address.country).toBe("India");
    expect(address.latitude).toBe("12.9716");
    expect(address.longitude).toBe("77.5946");
    expect(address.placeId).toBe("ChIJ_test_place");
  });

  it("defaults the country and tolerates missing components", () => {
    const address = mapAddressComponents([{ longText: "Bengaluru", types: ["locality"] }]);
    expect(address.city).toBe("Bengaluru");
    expect(address.country).toBe("India");
    expect(address.latitude).toBe("");
  });

  it("reports a clear error when Google Places is not configured", async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    await expect(autocompletePlaces("MG Road")).rejects.toMatchObject({ code: "not_configured" });
    await expect(autocompletePlaces("MG Road")).rejects.toBeInstanceOf(PlacesError);
  });

  it("reports a clear error when Google Translate is not configured", async () => {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;
    await expect(translateTexts(["Dashboard"])).rejects.toMatchObject({ status: 503 });
  });
});
