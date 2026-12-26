import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { Catalogue } from "./member";

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex min-h-svh flex-col">
            <Catalogue
                guestLinks={
                    <>
                        <Link href="/">
                            <BrandLogo width={100} />
                        </Link>
                        <Link href="/discover">Explore the catalogue →</Link>
                    </>
                }
            >
                {children}
            </Catalogue>
        </div>
    );
}
