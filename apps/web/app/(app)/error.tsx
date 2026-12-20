"use client";
import { PageNotice } from "../_ui/page";
import { Button } from "../_ui/controls";

export default function AppError({ reset }: { reset: () => void }) {
    return (
        <PageNotice
            title="This page couldn’t load"
            actions={<Button onClick={reset}>Try again</Button>}
        >
            Check your connection or try again in a moment.
        </PageNotice>
    );
}
