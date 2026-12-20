// Public dates use one calendar across server rendering and hydration.
// Local diary entries keep their user-selected calendar date.
const calendar = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
});

export function displayDate(instant: string) {
    return calendar.format(new Date(instant));
}
