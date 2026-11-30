import {
  ADDRESS_KEYS,
  addressColumns,
  addressField,
  composeAddress,
  isAddressEmpty,
  readAddress,
  type AddressData,
} from "@bsc/backend/lib/address";

export type AddressPayload = {
  sameAsPermanent: boolean;
  present: AddressData;
  permanent: AddressData;
  presentLine: string;
  permanentLine: string;
  columns: Record<string, string | number | boolean | null | undefined>;
};

function nullableColumns(
  prefix: "present" | "permanent",
  data: AddressData,
  submitted: boolean,
): Record<string, string | number | null | undefined> {
  const columns: Record<string, string | number | null | undefined> = addressColumns(prefix, data);
  if (!submitted) return columns;
  // The section was edited: blank fields must clear the stored value.
  for (const key of Object.keys(columns)) {
    if (columns[key] === undefined) columns[key] = null;
  }
  return columns;
}

/**
 * Resolves the twin-address payload.
 *
 * - `sameAsPermanent` makes the permanent address authoritative.
 * - On edit, existing permanent data is reused when the flag is set but the
 *   permanent section was not submitted (prevents accidental data loss).
 * - Legacy single-line columns stay in sync so existing reports/PDFs work.
 */
export function resolveAddressPayload(
  input: Record<string, unknown>,
  existing?: Record<string, unknown> | null,
): AddressPayload {
  const sameAsPermanent = input.sameAsPermanent === true || input.sameAsPermanent === "true";
  let present = readAddress(input, "present");
  let permanent = readAddress(input, "permanent");

  if (sameAsPermanent) {
    if (isAddressEmpty(permanent) && existing) permanent = readAddress(existing, "permanent");
    present = { ...permanent };
  }

  const presentSubmitted = ADDRESS_KEYS.some((key) => input[addressField("present", key)] !== undefined);
  const permanentSubmitted = ADDRESS_KEYS.some((key) => input[addressField("permanent", key)] !== undefined);

  const presentLine = composeAddress(present);
  const permanentLine = composeAddress(permanent);

  const columns: Record<string, string | number | boolean | null | undefined> = {
    ...nullableColumns("present", present, presentSubmitted || sameAsPermanent),
    ...nullableColumns("permanent", permanent, permanentSubmitted),
    sameAsPermanent,
  };

  if (presentLine) {
    columns.currentAddress = presentLine;
    if (present.state) columns.state = present.state;
    if (present.district) columns.district = present.district;
    if (present.pincode) columns.pincode = present.pincode;
  }
  if (permanentLine) columns.permanentAddress = permanentLine;

  return {
    sameAsPermanent,
    present,
    permanent,
    presentLine,
    permanentLine,
    columns,
  };
}
