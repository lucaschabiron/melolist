import type { ComponentProps, ReactNode } from "react";

type FieldProps = Omit<ComponentProps<"input">, "name"> & {
    name: string;
    label: ReactNode;
    error?: string;
    hint?: ReactNode;
};

export function Field({
    name,
    id = name,
    label,
    hint,
    error,
    className = "",
    ...props
}: FieldProps) {
    const message = error || hint;
    return (
        <div className="ui-field-group">
            <label htmlFor={id}>{label}</label>
            <input
                {...props}
                id={id}
                name={name}
                className={("ui-field " + className).trim()}
                aria-invalid={error ? true : undefined}
                aria-describedby={message ? id + "-message" : undefined}
            />
            {message && (
                <p id={id + "-message"} role={error ? "alert" : undefined}>
                    {message}
                </p>
            )}
        </div>
    );
}

// Wait for React to associate the error messages before moving the cursor.
export function focusInvalid(form: HTMLFormElement) {
    requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
}
