import { SiteFooter } from "../_ui/site-footer";
import { Header } from "./header";

export default function AppLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex min-h-svh flex-col bg-canvas">
            <Header />
            {children}
            <SiteFooter />
        </div>
    );
}
