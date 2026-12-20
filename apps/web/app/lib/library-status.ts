export const STATUSES = [
    { id: "backlog", label: "Backlog" },
    { id: "listening", label: "Listening" },
    { id: "listened", label: "Listened" },
    { id: "loved", label: "Loved" },
    { id: "shelved", label: "Shelved" },
] as const;
export type StatusId = (typeof STATUSES)[number]["id"];
