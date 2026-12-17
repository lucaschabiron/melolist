import type { HomeFeed, HomeDiscovery } from "@melolist/api";
import { myLibrary } from "./my-library";
import { HomeView } from "./home-view";

export const metadata = { title: "Home · MeloList" };

export default async function Home() {
    const library = await myLibrary();
    const [dashboard, feed, discovery] = await Promise.all([
        library.dashboard(),
        library.read<HomeFeed>("me/feed"),
        library.read<HomeDiscovery>("me/discover").catch(() => null),
    ]);
    return (
        <HomeView
            handle={library.handle}
            dashboard={dashboard}
            initialFeed={feed}
            discovery={discovery}
        />
    );
}
