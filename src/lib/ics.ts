export interface ICSEventInput {
  id: string;
  title: string;
  description: string;
  location: string;
  url: string;
  startsAt: Date | string;
  endsAt: Date | string;
}

function formatICSDate(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeICSText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function generateICSContent(event: ICSEventInput): string {
  const now = formatICSDate(new Date());
  const start = formatICSDate(event.startsAt);
  const end = formatICSDate(event.endsAt);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DevProof//Tech Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.id}@devproof.app`,
    `DTSTAMP:${now}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeICSText(event.title)}`,
    `DESCRIPTION:${escapeICSText(`${event.description}\n\nJoin Link: ${event.url}`)}`,
    `LOCATION:${escapeICSText(event.location)}`,
    `URL:${event.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return lines.join("\r\n");
}
