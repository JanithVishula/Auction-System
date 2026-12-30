const pad = (value: number) => String(value).padStart(2, '0');

/** An ISO time as a date-and-time field needs it, in the visitor's own time zone. */
export function timeToField(iso: string | null): string {
  if (iso === null) return '';
  const time = new Date(iso);
  const date = `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
  return `${date}T${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/** The opposite of `timeToField`. Empty gives null, and an impossible time stays as typed. */
export function fieldToTime(text: string): string | null {
  if (text === '') return null;
  const time = new Date(text);
  return Number.isNaN(time.getTime()) ? text : time.toISOString();
}

/** Such as "17 Jan 2027, 14:30 GMT+5:30". */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Such as "2 minutes" or "90 seconds". */
export function formatSeconds(seconds: number): string {
  const [amount, unit] = seconds % 60 === 0 ? [seconds / 60, 'minute'] : [seconds, 'second'];
  return `${amount} ${unit}${amount === 1 ? '' : 's'}`;
}
