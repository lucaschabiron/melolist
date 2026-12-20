import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { Catalogue } from "./member";
import css from "./public.module.css";

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <Catalogue
            footer={
                <footer className={css.footer}>
                    <Link href="/">
                        <BrandLogo width={100} />
                    </Link>
                    <Link href="/discover">Explore the catalogue →</Link>
                </footer>
            }
        >
            {children}
        </Catalogue>
    );
}
