"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, MapPin, Search } from "lucide-react";
import { ADDRESS_KEYS, addressField, writeAddress, type AddressPrefix } from "@bsc/backend/lib/address";
import { useI18n } from "@/components/i18n/i18n-provider";
import { Field, Input } from "@/components/ui/input";
import { cn } from "@bsc/backend/lib/utils";

type Suggestion = { placeId: string; main: string; secondary: string; description: string };

/**
 * Twin-address block: Google Places autocomplete on top of fully editable
 * structured fields, so every field can also be entered manually when Google
 * is unreachable, over quota or not configured.
 */
export function AddressSection({
  prefix,
  title,
  hint,
  values,
  onChange,
  errors = {},
  disabled,
  required,
}: {
  prefix: AddressPrefix;
  title: string;
  hint?: string;
  values: Record<string, string>;
  onChange: (updates: Record<string, string>) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  required?: boolean;
}) {
  const { t } = useI18n();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [justSelected, setJustSelected] = useState(false);
  const sessionToken = useRef<string>(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `sess-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const container = useRef<HTMLDivElement>(null);

  const field = (key: (typeof ADDRESS_KEYS)[number]) => values[addressField(prefix, key)] ?? "";

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  // Debounced, cancellable autocomplete requests.
  useEffect(() => {
    if (disabled || justSelected) return;
    const term = query.trim();
    if (term.length < 3) {
      setSuggestions([]);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const response = await fetch("/api/places/autocomplete", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
          body: JSON.stringify({ input: term, sessionToken: sessionToken.current }),
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError(typeof data.error === "string" ? data.error : t("address.unavailable"));
          setSuggestions([]);
          setConfigured(true);
          setOpen(true);
          return;
        }
        setConfigured(data.configured !== false);
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        setHighlighted(0);
        setOpen(true);
      } catch (fetchError) {
        if ((fetchError as Error).name !== "AbortError") {
          setError(t("address.unavailable"));
        }
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, disabled, justSelected, t]);

  async function selectSuggestion(suggestion: Suggestion) {
    setQuery(suggestion.description || suggestion.main);
    setOpen(false);
    setSuggestions([]);
    setJustSelected(true);
    setLoadingDetails(true);
    try {
      const response = await fetch("/api/places/details", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          placeId: suggestion.placeId,
          sessionToken: sessionToken.current,
          description: suggestion.description,
          main: suggestion.main,
          secondary: suggestion.secondary,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.place?.address) {
        onChange(writeAddress(prefix, data.place.address));
        toast.success(t("address.selected"));
        return;
      }
      // Fallback: extract structured fields directly from the suggestion text so fields still autofill.
      const text = suggestion.description || [suggestion.main, suggestion.secondary].filter(Boolean).join(", ");
      const pinMatch = text.match(/\b([1-9]\d{5})\b/);
      const parts = text
        .split(",")
        .map((p) => p.replace(/\b[1-9]\d{5}\b/g, "").trim())
        .filter((p) => p.length > 0 && p.toLowerCase() !== "india");
      onChange(
        writeAddress(prefix, {
          house: "",
          street: "",
          area: parts[0] ?? "",
          village: parts[0] ?? "",
          city: parts[1] ?? parts[0] ?? "",
          district: parts.length >= 3 ? parts[parts.length - 2] : parts[1] ?? "",
          state: parts.length >= 1 ? parts[parts.length - 1] : "",
          pincode: pinMatch?.[1] ?? "",
          country: "India",
          latitude: "",
          longitude: "",
          placeId: suggestion.placeId,
        }),
      );
      toast.success(t("address.selected"));
    } catch {
      toast.error(t("address.unavailable"));
    } finally {
      setLoadingDetails(false);
      setJustSelected(false);
      sessionToken.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `sess-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  }

  function onSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlighted((index) => Math.min(suggestions.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" && open && suggestions[highlighted]) {
      event.preventDefault();
      void selectSuggestion(suggestions[highlighted]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  const unavailable = configured === false || !!error;
  const manualHint = useMemo(() => (unavailable ? t("address.unavailable") : t("address.selectHint")), [unavailable, t]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby={`${prefix}-address-title`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={`${prefix}-address-title`} className="section-title flex items-center gap-2">
            <MapPin className="h-4 w-4 text-brand-600" />
            {title}
            {required ? <span className="text-red-500">*</span> : null}
          </h3>
          {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
        </div>
        {disabled ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> {t("address.synced")}
          </span>
        ) : null}
      </div>

      <div className="relative" ref={container}>
        <label className="field-label" htmlFor={`${prefix}-address-search`}>
          {t("address.search")}
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id={`${prefix}-address-search`}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            disabled={disabled}
            value={query}
            onChange={(event) => {
              setJustSelected(false);
              setQuery(event.target.value);
            }}
            onFocus={() => {
              if (suggestions.length) setOpen(true);
            }}
            onKeyDown={onSearchKeyDown}
            placeholder={t("address.searchPlaceholder")}
            className="pl-9 pr-10"
          />
          {searching || loadingDetails ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-brand-600" />
          ) : null}
        </div>

        <p className={cn("mt-1 text-xs", unavailable ? "text-amber-700" : "text-slate-500")}>{manualHint}</p>
        {!unavailable && !searching ? <p className="mt-0.5 text-[11px] text-slate-400">{t("address.keyboardHint")}</p> : null}

        {open && suggestions.length > 0 && !disabled ? (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-overlay"
          >
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.placeId} role="option" aria-selected={index === highlighted}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => void selectSuggestion(suggestion)}
                  className={cn(
                    "flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left",
                    index === highlighted ? "bg-brand-50" : "hover:bg-slate-50",
                  )}
                >
                  <span className="text-sm font-medium text-slate-800">{suggestion.main}</span>
                  {suggestion.secondary ? <span className="text-xs text-slate-500">{suggestion.secondary}</span> : null}
                </button>
              </li>
            ))}
            <li className="border-t border-slate-100 px-3 py-1.5 text-right text-[10px] uppercase tracking-wide text-slate-400">
              Powered by Google
            </li>
          </ul>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t("address.house")} error={errors[addressField(prefix, "house")]} htmlFor={addressField(prefix, "house")}>
          <Input
            id={addressField(prefix, "house")}
            data-field={addressField(prefix, "house")}
            value={field("house")}
            onChange={(event) => onChange({ [addressField(prefix, "house")]: event.target.value })}
            disabled={disabled}
            placeholder="12/A"
          />
        </Field>
        <Field label={t("address.street")} error={errors[addressField(prefix, "street")]} htmlFor={addressField(prefix, "street")} className="sm:col-span-2 lg:col-span-2">
          <Input
            id={addressField(prefix, "street")}
            value={field("street")}
            onChange={(event) => onChange({ [addressField(prefix, "street")]: event.target.value })}
            disabled={disabled}
            placeholder="MG Road"
          />
        </Field>
        <Field label={t("address.area")} error={errors[addressField(prefix, "area")]} htmlFor={addressField(prefix, "area")}>
          <Input
            id={addressField(prefix, "area")}
            value={field("area")}
            onChange={(event) => onChange({ [addressField(prefix, "area")]: event.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label={t("address.village")} error={errors[addressField(prefix, "village")]} htmlFor={addressField(prefix, "village")}>
          <Input
            id={addressField(prefix, "village")}
            value={field("village")}
            onChange={(event) => onChange({ [addressField(prefix, "village")]: event.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label={t("address.city")} error={errors[addressField(prefix, "city")]} htmlFor={addressField(prefix, "city")}>
          <Input
            id={addressField(prefix, "city")}
            value={field("city")}
            onChange={(event) => onChange({ [addressField(prefix, "city")]: event.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label={t("address.district")} error={errors[addressField(prefix, "district")]} htmlFor={addressField(prefix, "district")}>
          <Input
            id={addressField(prefix, "district")}
            value={field("district")}
            onChange={(event) => onChange({ [addressField(prefix, "district")]: event.target.value })}
            disabled={disabled}
          />
        </Field>
        <Field label={t("address.state")} error={errors[addressField(prefix, "state")]} htmlFor={addressField(prefix, "state")}>
          <Input
            id={addressField(prefix, "state")}
            value={field("state")}
            onChange={(event) => onChange({ [addressField(prefix, "state")]: event.target.value })}
            disabled={disabled}
            placeholder="Karnataka"
          />
        </Field>
        <Field label={t("address.pincode")} error={errors[addressField(prefix, "pincode")]} htmlFor={addressField(prefix, "pincode")}>
          <Input
            id={addressField(prefix, "pincode")}
            inputMode="numeric"
            maxLength={10}
            value={field("pincode")}
            onChange={(event) => {
              const val = event.target.value;
              onChange({ [addressField(prefix, "pincode")]: val });
              const cleanPin = val.trim();
              if (/^[1-9]\d{5}$/.test(cleanPin) && !disabled && (!field("district") || !field("state"))) {
                void fetch("/api/places/details", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
                  body: JSON.stringify({ placeId: `pin:${cleanPin}:0`, description: cleanPin }),
                })
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    if (d?.place?.address) {
                      const a = d.place.address;
                      onChange({
                        ...(field("area") ? {} : { [addressField(prefix, "area")]: a.area ?? "" }),
                        ...(field("village") ? {} : { [addressField(prefix, "village")]: a.village ?? "" }),
                        ...(field("city") ? {} : { [addressField(prefix, "city")]: a.city ?? "" }),
                        ...(field("district") ? {} : { [addressField(prefix, "district")]: a.district ?? "" }),
                        ...(field("state") ? {} : { [addressField(prefix, "state")]: a.state ?? "" }),
                        ...(field("country") ? {} : { [addressField(prefix, "country")]: a.country || "India" }),
                      });
                    }
                  })
                  .catch(() => undefined);
              }
            }}
            disabled={disabled}
            placeholder="560001"
          />
        </Field>
        <Field label={t("address.country")} error={errors[addressField(prefix, "country")]} htmlFor={addressField(prefix, "country")}>
          <Input
            id={addressField(prefix, "country")}
            value={field("country")}
            onChange={(event) => onChange({ [addressField(prefix, "country")]: event.target.value })}
            disabled={disabled}
            placeholder="India"
          />
        </Field>
      </div>

      <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-700">{t("address.latitude")} / {t("address.longitude")} / {t("address.placeId")}</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label={t("address.latitude")} htmlFor={addressField(prefix, "latitude")}>
            <Input id={addressField(prefix, "latitude")} value={field("latitude")} readOnly className="bg-white" />
          </Field>
          <Field label={t("address.longitude")} htmlFor={addressField(prefix, "longitude")}>
            <Input id={addressField(prefix, "longitude")} value={field("longitude")} readOnly className="bg-white" />
          </Field>
          <Field label={t("address.placeId")} hint={t("address.placeIdHint")} htmlFor={addressField(prefix, "placeId")}>
            <Input id={addressField(prefix, "placeId")} value={field("placeId")} readOnly className="bg-white" />
          </Field>
        </div>
      </details>
    </section>
  );
}
