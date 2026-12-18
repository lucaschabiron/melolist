import Link from "next/link";
import { BrandLogo } from "../brand-logo";
import { Catalogue, Member } from "./member";
import css from "./public.module.css";

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <Catalogue
            guest={
                <header className={css.header}>
                    <Link href="/" aria-label="MeloList home">
                        <BrandLogo width={129} />
                    </Link>
                    <nav aria-label="Explore">
                        <Link href="/discover">Discover</Link>
                        <Link href="/charts">Charts</Link>
                        <Link href="/new-releases">New releases</Link>
                        <Link href="/community">Community</Link>
                        <Link href="/guides">Guides</Link>
                    </nav>
                    <Member />
                </header>
            }
        >
            <div className={css.site}>
                {children}
                <footer className={css.footer}>
                    <Link href="/">
                        <BrandLogo width={100} />
                    </Link>
                    <Link href="/discover">Explore the catalogue →</Link>
                </footer>
            </div>
        </Catalogue>
    );
}
