import Image from "next/image";
import accord from "../public/logo-wordmark.svg";

// Import the asset so Next gives each revision its own cache key.
export function BrandLogo({
    width = 140,
    className,
}: {
    width?: number;
    className?: string;
}) {
    return (
        <Image
            src={accord}
            translate="no"
            alt="MeloList"
            width={width}
            height={Math.round((width * 100) / 492)}
            className={`brand-logo ${className ?? ""}`}
            priority
            unoptimized
        />
    );
}
