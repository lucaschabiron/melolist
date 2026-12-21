"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./controls";
import { Modal } from "./dialog";

type Decision = {
    title: string;
    message: ReactNode;
    confirm: string;
    cancel: string;
    onConfirm: () => void;
};

// A hidden Settings panel can still own an unsaved draft. Render outside
// that panel, and leave the underlying editor mounted while the user decides.
export function useConfirmation() {
    const [decision, ask] = useState<Decision | null>(null);
    const close = () => ask(null);
    const confirmation =
        decision &&
        createPortal(
            <Modal label={decision.title} close={close}>
                <h2>{decision.title}</h2>
                <p>{decision.message}</p>
                <div className="ui-actions">
                    <Button tone="secondary" data-initial-focus onClick={close}>
                        {decision.cancel}
                    </Button>
                    <Button
                        tone="danger"
                        onClick={() => {
                            close();
                            decision.onConfirm();
                        }}
                    >
                        {decision.confirm}
                    </Button>
                </div>
            </Modal>,
            document.body,
        );
    return { ask, confirmation };
}
