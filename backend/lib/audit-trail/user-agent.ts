/** Small dependency-free user-agent classifier for audit records. */
export type ParsedUserAgent = { browser: string | null; os: string | null; deviceType: string | null };

export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
  if (!ua) return { browser: null, os: null, deviceType: null };

  const version = (re: RegExp) => {
    const m = ua.match(re);
    return m?.[1] ? m[1].split(".")[0] : "";
  };
  let browser = "Other";
  if (/Edg\//.test(ua)) browser = `Edge ${version(/Edg\/([\d.]+)/)}`;
  else if (/OPR\/|Opera/.test(ua)) browser = `Opera ${version(/OPR\/([\d.]+)/)}`;
  else if (/SamsungBrowser\//.test(ua)) browser = `Samsung Internet ${version(/SamsungBrowser\/([\d.]+)/)}`;
  else if (/Firefox\//.test(ua)) browser = `Firefox ${version(/Firefox\/([\d.]+)/)}`;
  else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = `Chrome ${version(/Chrome\/([\d.]+)/)}`;
  else if (/Safari\//.test(ua) && /Version\//.test(ua)) browser = `Safari ${version(/Version\/([\d.]+)/)}`;
  else if (/node|undici|curl|axios|python|PostmanRuntime/i.test(ua)) browser = "API client";

  let os = "Other";
  if (/Windows NT/.test(ua)) os = "Windows";
  else if (/Android/.test(ua)) os = `Android ${version(/Android ([\d.]+)/)}`.trim();
  else if (/iPhone|iPad|iPod/.test(ua)) os = "iOS";
  else if (/Mac OS X/.test(ua)) os = "macOS";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";

  let deviceType = "Desktop";
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) deviceType = "Tablet";
  else if (/Mobi|iPhone|iPod|Android/.test(ua)) deviceType = "Mobile";
  else if (browser === "API client") deviceType = "Script";

  return { browser: browser.trim(), os, deviceType };
}
