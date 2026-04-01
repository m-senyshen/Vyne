const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

export function timeToSliderValue(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function sliderValueToTime(value: number) {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatTimeLabel(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const normalizedHours = hours % 12 === 0 ? 12 : hours % 12;

  return `${normalizedHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function buildLocalTimestamp(date: string, time: string) {
  return `${date}T${time}:00`;
}

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatLocalTime(date: Date) {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${hours}:${minutes}`;
}

export function getRoundedCurrentLocalDateTime() {
  const now = new Date();
  const rounded = new Date(now);
  const minutes = rounded.getMinutes();

  // Round to the nearest hour so the first view is easy to understand and demo.
  if (minutes >= 30) {
    rounded.setHours(rounded.getHours() + 1);
  }

  rounded.setMinutes(0, 0, 0);

  return {
    date: formatLocalDate(rounded),
    time: formatLocalTime(rounded)
  };
}

export function formatTorontoDateTime(date: string, time: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  const monthLabel = MONTH_NAMES[month - 1] ?? "Unknown";
  const period = hours >= 12 ? "PM" : "AM";
  const normalizedHours = hours % 12 === 0 ? 12 : hours % 12;
  const minuteLabel = String(minutes).padStart(2, "0");

  return `${monthLabel} ${day}, ${year} at ${normalizedHours}:${minuteLabel} ${period}`;
}
