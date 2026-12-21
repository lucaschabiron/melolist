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

// Date inputs use the listener’s local calendar day.
export function today() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
}
